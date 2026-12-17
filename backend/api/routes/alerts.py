"""Telegram alerts (link / unlink / which alerts) and strategy auto paper-trading settings,
plus the jobs that use them: the bot webhook, the morning board message, the auto-trade run."""

import hmac
import logging
from decimal import Decimal
from typing import Annotated, Literal

import httpx
from fastapi import APIRouter, Depends, Header, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.analytics.patterns.library import BY_ID
from backend.api.deps import (
    AngelFactory,
    Db,
    Found,
    config_or_503,
    get_angel_factory,
    is_owner,
)
from backend.api.routes.cron import require_cron
from backend.core import config
from backend.core.errors import ApiError
from backend.db.models import PaperAuto, UsageMark, User, utcnow
from backend.db.session import get_db
from backend.integrations.angel import AngelError
from backend.integrations.telegram import API as TELEGRAM_API
from backend.services import alerts, api_keys, board, paper, paper_auto, pattern_scan, sessions
from backend.services.paper_prices import AngelPrices

log = logging.getLogger("trade_lab.alerts")
router = APIRouter()

Kind = Literal["fills", "stops", "board", "patterns", "auto", "system"]


# ---------- Telegram ----------


class TelegramOut(BaseModel):
    configured: bool  # the bot token is set on the server
    bot: str | None
    linked: bool
    alerts: list[str]
    kinds: list[str]  # the alerts this user may pick


class LinkOut(BaseModel):
    code: str
    url: str | None  # https://t.me/<bot>?start=<code>


class AlertsIn(BaseModel):
    alerts: list[Kind] = Field(max_length=6)


def _status(db: Session, user: User) -> TelegramOut:
    row = alerts.link_of(db, user.id)
    kinds = alerts.kinds_for(is_owner(user))
    chosen = (row.alerts if row else ",".join(kinds)).split(",")
    return TelegramOut(
        configured=alerts.enabled(),
        bot=config.telegram_bot_name(),
        linked=bool(row and row.chat_id),
        alerts=[k for k in chosen if k in kinds],
        kinds=list(kinds),
    )


@router.get("/api/telegram", response_model=TelegramOut)
def telegram_status(found: Found, db: Db) -> TelegramOut:
    return _status(db, found[0])


@router.post("/api/telegram/link", response_model=LinkOut)
def telegram_link(found: Found, db: Db) -> LinkOut:
    """A one-time code (15 minutes): send `/start CODE` to the bot, or open the link."""
    if not alerts.enabled():
        raise ApiError(503, "telegram_off", "Telegram alerts are not set up on the server yet.")
    code = alerts.start_link(db, found[0].id)
    bot = config.telegram_bot_name()
    return LinkOut(code=code, url=f"https://t.me/{bot}?start={code}" if bot else None)


@router.patch("/api/telegram", response_model=TelegramOut)
def telegram_alerts(body: AlertsIn, found: Found, db: Db) -> TelegramOut:
    allowed = alerts.kinds_for(is_owner(found[0]))
    alerts.set_alerts(db, found[0].id, [k for k in body.alerts if k in allowed])
    return _status(db, found[0])


@router.delete("/api/telegram", response_model=TelegramOut)
def telegram_unlink(found: Found, db: Db) -> TelegramOut:
    alerts.unlink(db, found[0].id)
    return _status(db, found[0])


@router.post("/api/telegram/webhook")
async def telegram_webhook(
    request: Request,
    db: Annotated[Session, Depends(get_db)],
    x_telegram_bot_api_secret_token: Annotated[str | None, Header()] = None,
) -> dict[str, bool]:
    """Updates from Telegram, checked with the secret given to setWebhook."""
    secret = config_or_503(config.telegram_webhook_secret)
    given = (x_telegram_bot_api_secret_token or "").encode()
    if not hmac.compare_digest(given, secret.encode()):
        raise ApiError(401, "unauthorized", "Unauthorized.")
    update = await request.json()
    if isinstance(update, dict):
        alerts.handle_update(db, update)
    return {"ok": True}


class SetupOut(BaseModel):
    ok: bool
    description: str


@router.post(
    "/api/cron/telegram-setup", response_model=SetupOut, dependencies=[Depends(require_cron)]
)
def telegram_setup(request: Request) -> SetupOut:
    """Point the bot's webhook at this server (run once after setting the env vars)."""
    token = config.telegram_token()
    if not token:
        raise ApiError(503, "telegram_off", "TELEGRAM_BOT_TOKEN is not set.")
    secret = config_or_503(config.telegram_webhook_secret)
    url = str(request.base_url).rstrip("/").replace("http://", "https://") + "/api/telegram/webhook"
    res = httpx.post(
        f"{TELEGRAM_API}/bot{token}/setWebhook",
        json={"url": url, "secret_token": secret, "allowed_updates": ["message", "callback_query"]},
        timeout=10,
    )
    body = res.json() if res.headers.get("content-type", "").startswith("application/json") else {}
    return SetupOut(ok=bool(body.get("ok")), description=str(body.get("description", ""))[:200])


BOARD_SENT = "telegram_board_day"  # usage_marks row: the last board day sent (as an ordinal)


class SentOut(BaseModel):
    sent: int


@router.post(
    "/api/cron/telegram-board", response_model=SentOut, dependencies=[Depends(require_cron)]
)
def telegram_board(db: Annotated[Session, Depends(get_db)]) -> SentOut:
    """After the nightly board: the top 10 buy signals to everyone who wants them."""
    day = board.latest_day(db)
    if day is None or not alerts.enabled():
        return SentOut(sent=0)
    # once per board day: the job can run twice (late GitHub schedule + fallback)
    mark = db.get(UsageMark, BOARD_SENT)
    if mark is not None and mark.step >= day.toordinal():
        return SentOut(sent=0)
    if mark is None:
        db.add(UsageMark(name=BOARD_SENT, step=day.toordinal(), updated_at=utcnow()))
    else:
        mark.step, mark.updated_at = day.toordinal(), utcnow()
    db.commit()
    top = board.rows(db, day, "bull")[:10]
    if not top:
        return SentOut(sent=0)
    lines = [f"<b>📈 Signal Board · {day:%d %b}</b> (top {len(top)} buys)"]
    for i, (r, inst) in enumerate(top, 1):
        flag = " 🔥" if r.score >= 70 else ""
        lines.append(f"{i}. <b>{inst.symbol}</b> · score {r.score}{flag} · ₹{r.close / 100:,.2f}")
    lines.append("Paper only. Signals are not a guarantee.")
    text = "\n".join(lines)
    users = list(db.scalars(select(User)))
    sent = sum(alerts.notify(db, u.id, "board", text) for u in users)
    pday = pattern_scan.latest_day(db)
    for u in users if pday is not None else []:
        hits = pattern_scan.watchlist_hits(db, u.id, pday)  # type: ignore[arg-type]
        if not hits:
            continue
        dot = {"bull": "🟢", "bear": "🔴"}
        rows = [f"<b>🕯 Candle patterns on your watchlist · {pday:%d %b}</b>"]
        rows += [
            f"{dot.get(h.side, '⚪')} <b>{i.symbol}</b> · {BY_ID[h.pattern].name} ({h.state})"
            for h, i in hits[:15]
            if h.pattern in BY_ID
        ]
        sent += alerts.notify(db, u.id, "patterns", "\n".join(rows))
    return SentOut(sent=sent)


# ---------- strategy auto paper-trading ----------


class AutoStrategyOut(BaseModel):
    id: str
    name: str
    category: str


class AutoOut(BaseModel):
    enabled: bool
    strategies: list[str]
    universe: str
    per_trade: str
    last_run: str | None
    last_note: str
    available: list[AutoStrategyOut]
    universes: list[str]


class AutoIn(BaseModel):
    enabled: bool
    strategies: list[str] = Field(max_length=10)
    universe: str = Field(max_length=20)
    per_trade: Annotated[Decimal, Field(gt=0, max_digits=12, decimal_places=2)]


def _auto(row: PaperAuto) -> AutoOut:
    return AutoOut(
        enabled=row.enabled,
        strategies=paper_auto.chosen(row),
        universe=row.universe,
        per_trade=f"{row.per_trade:.2f}",
        last_run=row.last_run.isoformat() if row.last_run else None,
        last_note=row.last_note,
        available=[
            AutoStrategyOut(id=s.id, name=s.name, category=s.category)
            for s in paper_auto.strategies()
        ],
        universes=list(paper_auto.UNIVERSES),
    )


@router.get("/api/paper/auto", response_model=AutoOut)
def auto_get(found: Found, db: Db) -> AutoOut:
    return _auto(paper_auto.settings(db, found[0].id))


@router.put("/api/paper/auto", response_model=AutoOut)
def auto_put(body: AutoIn, found: Found, db: Db) -> AutoOut:
    try:
        row = paper_auto.update(
            db,
            found[0].id,
            enabled=body.enabled,
            strategy_ids=body.strategies,
            universe=body.universe,
            per_trade=body.per_trade,
        )
    except paper_auto.AutoError as exc:
        raise ApiError(400, "invalid_auto", str(exc)) from exc
    return _auto(row)


@router.post("/api/paper/auto/kill", response_model=AutoOut)
def auto_kill(found: Found, db: Db) -> AutoOut:
    """Kill switch: off now, pending auto buys cancelled."""
    n = paper_auto.kill(db, found[0].id)
    alerts.notify(
        db, found[0].id, "auto", f"🛑 Auto-trading switched off ({n} pending buys cancelled)."
    )
    return _auto(paper_auto.settings(db, found[0].id))


class AutoRunOut(BaseModel):
    users: int
    ran: int
    skipped: int
    buys: int
    sells: int
    failed: int


@router.post(
    "/api/cron/paper-auto", response_model=AutoRunOut, dependencies=[Depends(require_cron)]
)
def auto_run(
    db: Annotated[Session, Depends(get_db)],
    angel: Annotated[AngelFactory, Depends(get_angel_factory)],
) -> AutoRunOut:
    """Evening, after the board: run each enabled user's strategies with their own session."""
    key = config_or_503(config.session_key)
    rows = list(db.scalars(select(PaperAuto).where(PaperAuto.enabled.is_(True))))
    out = AutoRunOut(users=len(rows), ran=0, skipped=0, buys=0, sells=0, failed=0)
    now = paper.now_ts()
    for row in rows:
        user = db.get(User, row.user_id)
        session = sessions.latest_for_client(db, user.client_code) if user else None
        api_key = api_keys.for_user(user, key) if user else None
        if user is None or session is None or api_key is None:
            out.skipped += 1
            row.last_note = "Skipped: no Angel login today (log in once a day to run it)."
            db.commit()
            if user is not None:
                alerts.notify(
                    db,
                    user.id,
                    "auto",
                    "⚠️ Auto-trading skipped today: log in to Trade-Lab once a day so it can run.",
                )
            continue
        try:
            res = paper_auto.run(
                db, user.id, AngelPrices(angel(api_key, sessions.angel_jwt(session, key))), now
            )
        except AngelError as exc:
            db.rollback()
            out.failed += 1
            log.warning("paper_auto_failed", extra={"user_id": user.id, "error": str(exc)})
            continue
        out.ran += 1
        out.buys += len(res.buys)
        out.sells += len(res.sells)
        if res.buys or res.sells or res.skipped:
            parts = ["<b>🤖 Auto paper-trading</b> (orders run at the next open)"]
            parts += [f"Buy {b}" for b in res.buys] + [f"Sell {s}" for s in res.sells]
            parts += [f"Skipped {s}" for s in res.skipped[:5]]
            alerts.notify(db, user.id, "auto", "\n".join(parts))
    log.info("paper_auto", extra=out.model_dump())
    return out
