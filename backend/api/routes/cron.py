"""Scheduled jobs, called by GitHub Actions with a secret header."""

import hmac
import logging
import time
from datetime import UTC, date, datetime
from datetime import time as clock
from decimal import Decimal
from typing import Annotated, Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Header
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.api.deps import AngelFactory, config_or_503, get_angel_factory
from backend.core import config
from backend.core.errors import ApiError
from backend.db.models import AuthSession, PaperAccount, User
from backend.db.session import get_db
from backend.fno.bhav import store as bhav_store
from backend.fno.sim import day as sim_day
from backend.integrations import github
from backend.integrations.angel import AngelError, RateLimitedError, RejectedError
from backend.services import (
    alerts,
    api_keys,
    candles,
    delivery,
    holidays,
    index_history,
    instruments,
    mtf,
    paper,
    runs,
    sessions,
    storage,
    updates,
    usage,
)

log = logging.getLogger("trade_lab.cron")
PREFETCH = 8  # stocks whose candles are read in one query
IST = ZoneInfo("Asia/Kolkata")

router = APIRouter(prefix="/api/cron")

BULK_THROTTLE = 0.45  # ~2 Angel calls per second (limit is 3)
SESSION_CODES = {"AG8001", "AG8002", "AG8003"}  # Angel: invalid / expired / missing token


def require_cron(authorization: Annotated[str | None, Header()] = None) -> None:
    secret = config_or_503(config.cron_secret)
    given = (authorization or "").removeprefix("Bearer ").strip()
    if not hmac.compare_digest(given.encode(), secret.encode()):
        raise ApiError(401, "unauthorized", "Unauthorized.")


# ---------- instrument master ----------


class MasterItemIn(BaseModel):
    token: str = Field(pattern=r"^\d{1,16}$")
    symbol: str = Field(min_length=1, max_length=40)
    name: str = Field(max_length=160, default="")
    kind: Literal["EQ", "INDEX"]
    industry: str = Field(max_length=80, default="")


class MasterIn(BaseModel):
    instruments: list[MasterItemIn] = Field(min_length=1, max_length=20000)
    members: dict[str, list[str]] = {}


class MasterOut(BaseModel):
    instruments: int
    members: dict[str, int]


@router.post("/instruments", response_model=MasterOut, dependencies=[Depends(require_cron)])
def sync_instruments(body: MasterIn, db: Annotated[Session, Depends(get_db)]) -> MasterOut:
    items = [instruments.MasterItem(**i.model_dump()) for i in body.instruments]
    n = instruments.replace_master(db, items, body.members)
    index_history.record(db, body.members, datetime.now(IST).date())
    counts = instruments.member_counts(db)
    log.info("instruments_synced", extra={"count": n, "members": counts})
    return MasterOut(instruments=n, members=counts)


# ---------- MTF margins (NSE VaR file) ----------


class MtfIn(BaseModel):
    day: date
    margins: dict[str, Annotated[Decimal, Field(gt=0, le=100)]] = Field(max_length=10000)


class MtfOut(BaseModel):
    stocks: int


@router.post("/mtf-margins", response_model=MtfOut, dependencies=[Depends(require_cron)])
def sync_mtf(body: MtfIn, db: Annotated[Session, Depends(get_db)]) -> MtfOut:
    """Replace the MTF-eligible list (symbol -> NSE margin %) with today's file."""
    n = mtf.replace(db, body.day, body.margins)
    log.info("mtf_margins_synced", extra={"count": n, "day": body.day.isoformat()})
    return MtfOut(stocks=n)


# ---------- delivery data (NSE daily file) ----------

DeliveryPoint = tuple[date, Annotated[int, Field(ge=0)], Annotated[int, Field(ge=0, le=10000)]]


def _symbol(db: Session, token: str) -> str:
    """A failed stock's name for the report (read only when one fails)."""
    inst = instruments.by_tokens(db, [token]).get(token)
    return inst.symbol if inst else token


class DeliveryIn(BaseModel):
    exchange: Literal["NSE"] = "NSE"
    # symbol -> [day, delivered qty, delivery % in basis points]
    series: dict[str, Annotated[list[DeliveryPoint], Field(max_length=4000)]] = Field(
        max_length=6000
    )


class DeliveryOut(BaseModel):
    stocks: int
    unknown: int


@router.post("/delivery", response_model=DeliveryOut, dependencies=[Depends(require_cron)])
def sync_delivery(body: DeliveryIn, db: Annotated[Session, Depends(get_db)]) -> DeliveryOut:
    """Merge daily delivery figures into each stock's series (resending days is harmless)."""
    pts = {s: [delivery.Point(*p) for p in v] for s, v in body.series.items()}
    n, unknown = delivery.save(db, body.exchange, pts)
    log.info("delivery_synced", extra={"stocks": n, "unknown": len(unknown)})
    return DeliveryOut(stocks=n, unknown=len(unknown))


# ---------- candles ----------


class BatchIn(BaseModel):
    cursor: str | None = Field(default=None, pattern=r"^\d{1,16}$")
    budget_s: float = Field(default=45, ge=1, le=55)
    force: bool = False


class BatchOut(BaseModel):
    status: Literal["ok", "partial", "skipped"]
    reason: str | None = None
    done: bool = False
    next_cursor: str | None = None
    synced: int = 0
    fresh: int = 0
    failed: list[str] = []
    remaining: int = 0


@router.post("/sync-batch", response_model=BatchOut, dependencies=[Depends(require_cron)])
def sync_batch(
    body: BatchIn,
    db: Annotated[Session, Depends(get_db)],
    angel: Annotated[AngelFactory, Depends(get_angel_factory)],
) -> BatchOut:
    """Sync the next slice of instruments within a time budget; call again with next_cursor."""
    owner = config_or_503(config.owner_client_code)
    session = sessions.latest_for_client(db, owner)
    key = config_or_503(config.session_key)
    owner_user = sessions.find_user(db, owner)
    api_key = api_keys.for_user(owner_user, key) if owner_user else None
    if session is None or api_key is None:
        log.info("cron_skipped", extra={"reason": "no_owner_session"})
        return BatchOut(status="skipped", reason="no_owner_session")

    client = angel(api_key, sessions.angel_jwt(session, key))
    client.throttle(BULK_THROTTLE)

    now = datetime.now(IST)
    today = now.date()
    last_closed = (
        today
        if holidays.is_trading_day(today) and now.hour * 60 + now.minute >= 15 * 60 + 45
        else holidays.previous_trading_day(today)
    )
    tokens = sorted(set(instruments.preload_tokens(db)) | set(candles.cached_tokens(db)), key=int)
    todo = [t for t in tokens if body.cursor is None or int(t) > int(body.cursor)]

    out = BatchOut(status="ok")
    started = time.monotonic()
    for i, token in enumerate(todo):
        if time.monotonic() - started > body.budget_s:
            out.remaining = len(todo) - i
            break
        if i % PREFETCH == 0:
            _keep = candles.prefetch(db, todo[i : i + PREFETCH])  # session holds weak refs
        try:
            if not body.force and candles.is_fresh(db, token, last_closed):
                out.fresh += 1
            else:
                candles.sync_instrument(db, client, token, today)
                out.synced += 1
        except RateLimitedError:
            db.rollback()
            out.status = "partial"
            out.reason = "angel_busy"
            out.remaining = len(todo) - i
            break
        except RejectedError as exc:
            db.rollback()
            if str(exc) in SESSION_CODES:
                log.info("cron_skipped", extra={"reason": "angel_session_expired"})
                return BatchOut(status="skipped", reason="angel_session_expired")
            out.failed.append(_symbol(db, token))
            log.warning("sync_rejected", extra={"token": token, "angel_code": str(exc)})
        except AngelError as exc:
            db.rollback()
            out.failed.append(_symbol(db, token))
            log.warning("sync_failed", extra={"token": token, "error": str(exc)})
        out.next_cursor = token
    out.done = out.remaining == 0 and out.status == "ok"
    log.info("sync_batch", extra=out.model_dump())
    return out


# ---------- storage guard ----------


class GuardOut(BaseModel):
    ok: bool
    db_mb: float
    free_mb: float
    evicted: int
    expired_runs: int
    view_only: bool


@router.post("/storage-guard", response_model=GuardOut, dependencies=[Depends(require_cron)])
def storage_guard(db: Annotated[Session, Depends(get_db)]) -> GuardOut:
    """Nightly: trim the candle cache back under its cap and report free space."""
    removed = storage.evict_cache(db)
    expired = runs.purge_expired(db)
    today = datetime.now(IST).date()
    paper.purge_orders(db, today)
    for user_id in db.scalars(select(PaperAccount.user_id)):
        problems = paper.reconcile_check(db, user_id, today)
        if problems:
            log.error("paper_reconcile_mismatch", extra={"user_id": user_id, "problems": problems})
            alerts.notify_owner(db, "system", f"⚠️ Paper P&L check failed: {problems[0]}")
    db.commit()
    rep = storage.report(db)
    out = GuardOut(
        ok=rep.ok,
        db_mb=round(rep.db_bytes / storage.MB, 1),
        free_mb=round(rep.free_bytes / storage.MB, 1),
        evicted=len(removed),
        expired_runs=expired,
        view_only=rep.view_only,
    )
    log.info("storage_guard", extra=out.model_dump())
    if not rep.ok:
        log.warning("storage_low", extra={"free_mb": out.free_mb})
        alerts.notify_owner(
            db, "system", f"⚠️ Trade-Lab storage low: {out.free_mb} MB free of the 500 MB database."
        )
    return out


# ---------- monthly update checklist ----------


class UpdateChecksOut(BaseModel):
    title: str
    body: str
    problems: int


@router.post("/update-checks", response_model=UpdateChecksOut, dependencies=[Depends(require_cron)])
def update_checks(db: Annotated[Session, Depends(get_db)]) -> UpdateChecksOut:
    """Text for the monthly GitHub issue (the workflow opens it)."""
    title, body, problems = updates.issue(db, datetime.now(IST).date())
    return UpdateChecksOut(title=title, body=body, problems=problems)


# ---------- daily kickoff (Vercel Cron) ----------

DAILY_WORKFLOW = "daily-candles.yml"


class KickoffOut(BaseModel):
    status: Literal["dispatched", "skipped"]
    reason: str = ""


def _now() -> datetime:
    return datetime.now(IST)


@router.get("/kickoff", response_model=KickoffOut, dependencies=[Depends(require_cron)])
def kickoff() -> KickoffOut:
    """Trading days in the evening, once NSE's delivery file is usually out (Vercel Cron, GET
    with the cron secret): start the "Daily candles" workflow now (delivery file, candles); the
    board, journal and alerts follow it. GitHub's own schedule stays
    as a late fallback that stands down once today's run has finished. Started once a day."""
    now = _now()
    if not holidays.is_trading_day(now.date()):
        return KickoffOut(status="skipped", reason="market holiday")
    if not config.github_dispatch_token():
        raise ApiError(503, "not_configured", "GITHUB_DISPATCH_TOKEN is not set.")
    already = github.dispatched_since(DAILY_WORKFLOW, now.astimezone(UTC).date())
    if already:
        return KickoffOut(status="skipped", reason="already started today")
    if not github.dispatch(DAILY_WORKFLOW):
        raise ApiError(502, "dispatch_failed", "GitHub did not start the workflow.")
    log.info("daily_kickoff")
    return KickoffOut(status="dispatched")


# ---------- nightly usage report ----------


class UsageIn(BaseModel):
    """Numbers only the GitHub job can read (with its own tokens); None = not measured."""

    github_minutes: int | None = Field(default=None, ge=0)
    github_public: bool = False  # public repo: Actions minutes are free
    cloudflare_today: int | None = Field(default=None, ge=0)
    backup_age_days: float | None = Field(default=None, ge=0)
    mode: Literal["report", "watch"] = "report"  # watch: message only when a 10% step is passed


class UsageOut(BaseModel):
    text: str
    sent: bool
    max_pct: int
    alerts: int = 0


@router.post("/usage-report", response_model=UsageOut, dependencies=[Depends(require_cron)])
def usage_report(body: UsageIn, db: Annotated[Session, Depends(get_db)]) -> UsageOut:
    """Telegram to the owner. report (nightly): every free tier against its limit, the worst
    first. watch (every few hours): only the tiers that passed a new 10% step."""
    now = datetime.now(IST)
    calls, cpu_ms = usage.last_30_days(db, now.date())
    db_mb = storage.db_bytes(db) / storage.MB
    lines = [
        usage.Line("Supabase DB", db_mb, usage.SUPABASE_DB_MB, "MB"),
        usage.Line("Vercel calls", calls, usage.VERCEL_CALLS, "in 30 days", "≈ our count"),
        usage.Line(
            "Vercel CPU",
            cpu_ms / 3_600_000,
            usage.VERCEL_CPU_H,
            "h in 30 days",
            f'≈ our estimate, <a href="{usage.VERCEL_USAGE_URL}">real number</a>',
        ),
        usage.Line(
            "Supabase egress",
            None,
            usage.SUPABASE_EGRESS_GB,
            "GB",
            f'no API, <a href="{usage.SUPABASE_USAGE_URL}">see dashboard</a>',
        ),
        usage.Line(
            "GitHub Actions",
            None if body.github_public else body.github_minutes,
            usage.GITHUB_MINUTES,
            "min",
            f"free while the repo is public ({body.github_minutes or 0} min used)"
            if body.github_public
            else "",
        ),
        usage.Line(
            "Cloudflare today",
            body.cloudflare_today,
            usage.CLOUDFLARE_DAY,
            "requests",
            "" if body.cloudflare_today is not None else "no Cloudflare token yet",
        ),
        usage.Line(
            "Last backup",
            body.backup_age_days,
            usage.BACKUP_MAX_DAYS,
            "days ago",
            "" if body.backup_age_days is not None else "none found",
            steps=False,
        ),
    ]
    when = now.strftime("%d %b %H:%M")
    crossed = usage.check_steps(db, lines, datetime.now(UTC))
    pcts = [ln.pct for ln in lines if ln.pct is not None]
    if body.backup_age_days is None:
        pcts.append(100)  # no backup at all is the worst case
    parts = [usage.alert_text(crossed, when)] if crossed else []
    if body.mode == "report":
        parts.append(usage.report_text(lines, when))
    text = "\n\n".join(parts)
    sent = alerts.notify_owner(db, "system", text) if text else False
    log.info(
        "usage_report",
        extra={
            "mode": body.mode,
            "sent": sent,
            "alerts": len(crossed),
            "max_pct": max(pcts, default=0),
        },
    )
    return UsageOut(text=text, sent=sent, max_pct=max(pcts, default=0), alerts=len(crossed))


# ---------- login reminder ----------

SITE_URL = "https://trade-lab-nse.vercel.app"
DATA_JOBS_UNTIL = clock(17, 30)  # the F&O data job runs at 16:10, its fallback at 17:10


class ReminderOut(BaseModel):
    status: Literal["done", "skipped"]
    reason: str = ""
    reminded: int = 0  # users without a session that lasts the day
    sent: int = 0  # of those, Telegram messages delivered


def _lasts_until(session: AuthSession | None, need: datetime) -> bool:
    if session is None:
        return False
    expires = session.expires_at
    if expires.tzinfo is None:
        expires = expires.replace(tzinfo=UTC)
    return expires >= need


def _login_text(owner: bool) -> str:
    why = (
        "Today's option prices and OI are recorded at 4:10 PM with your login."
        if owner
        else "Live prices and your paper orders use your login."
    )
    return (
        f"🔑 <b>Angel login needed</b>\n{why} "
        f'Log in this morning: <a href="{SITE_URL}">open Trade-Lab</a>'
    )


@router.post("/login-reminder", response_model=ReminderOut, dependencies=[Depends(require_cron)])
def login_reminder(db: Annotated[Session, Depends(get_db)]) -> ReminderOut:
    """Trading days, 08:30 (started by the Cloudflare alarm): Telegram to each user whose own
    Angel session will not last through the evening jobs."""
    now = _now()
    if not holidays.is_trading_day(now.date()):
        return ReminderOut(status="skipped", reason="market holiday")
    owner = config_or_503(config.owner_client_code)
    allowed = config_or_503(config.allowed_client_codes)
    need = datetime.combine(now.date(), DATA_JOBS_UNTIL, IST)
    reminded = sent = 0
    for user in db.scalars(select(User).order_by(User.id)):
        if user.client_code not in allowed:
            continue
        if _lasts_until(sessions.latest_for_client(db, user.client_code), need):
            continue
        reminded += 1
        sent += alerts.notify_login(db, user.id, _login_text(user.client_code == owner))
    log.info("login_reminder", extra={"reminded": reminded, "sent": sent})
    return ReminderOut(status="done", reminded=reminded, sent=sent)


# ---------- monthly backup copy ----------


class BackupIn(BaseModel):
    """The newest encrypted backup, found by the GitHub job; url None = none found."""

    url: str | None = Field(default=None, pattern=r"^https://github\.com/[\w.-]+/[\w.-]+/actions/")
    created: datetime | None = None
    size_mb: float | None = Field(default=None, ge=0)


class BackupOut(BaseModel):
    text: str
    sent: bool


@router.post("/backup-reminder", response_model=BackupOut, dependencies=[Depends(require_cron)])
def backup_reminder(body: BackupIn, db: Annotated[Session, Depends(get_db)]) -> BackupOut:
    """1st of the month: Telegram the owner a link to the newest backup to keep a copy (GitHub
    keeps each weekly backup only 30 days)."""
    if body.url is None:
        text = (
            "📦 <b>Monthly backup copy</b>\n⚠️ No backup found. Check the Backup workflow on GitHub."
        )
    else:
        when = body.created.astimezone(IST).strftime("%d %b %Y") if body.created else "?"
        size = f", {body.size_mb:.1f} MB" if body.size_mb is not None else ""
        text = (
            "📦 <b>Monthly backup copy</b>\n"
            f"Newest backup: {when}{size}, encrypted.\n"
            f'1. <a href="{body.url}">Download it</a> (logged in to GitHub)\n'
            "2. Put the zip in Google Drive → Trade-Lab backups\n"
            "3. Restoring needs Bitwarden → TL · BACKUP_PASSPHRASE"
        )
    sent = alerts.notify_owner(db, "system", text)
    log.info("backup_reminder", extra={"sent": sent, "found": body.url is not None})
    return BackupOut(text=text, sent=sent)


# ---------- NSE F&O bhavcopy (real daily premiums for the simulator) ----------


class BhavRecord(BaseModel):
    """One day as backend.fno.bhav.parse reads it (the runner downloads and parses NSE's file)."""

    v: int = Field(ge=1, le=99)
    day: date
    expiry: date
    lot: int = Field(ge=1, le=10_000)
    fut: list[float] = Field(min_length=4, max_length=4)
    # [strike, "C" | "P", open, high, low, close, oi, change in oi]
    opts: list[tuple[int, Literal["C", "P"], float, float, float, float, int, int]] = Field(
        max_length=400
    )


class BhavIn(BaseModel):
    records: list[BhavRecord] = Field(default=[], max_length=40)
    have_from: date | None = None  # also answer which days in [have_from, have_to] are stored
    have_to: date | None = None


class BhavOut(BaseModel):
    saved: int
    have: list[date]


@router.post("/fno-bhav", response_model=BhavOut, dependencies=[Depends(require_cron)])
def fno_bhav(body: BhavIn, db: Annotated[Session, Depends(get_db)]) -> BhavOut:
    """Store bhavcopy days (resending a day replaces it) and say which days are stored."""
    saved = bhav_store.save(db, [r.model_dump(mode="json") for r in body.records])
    have = (
        bhav_store.stored(db, body.have_from, body.have_to)
        if body.have_from and body.have_to
        else []
    )
    if saved:
        sim_day.clear_memo()
    log.info("fno_bhav", extra={"saved": saved})
    return BhavOut(saved=saved, have=have)
