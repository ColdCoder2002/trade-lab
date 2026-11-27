"""Backtest runs per user: a cache of recent results plus the ones the user saved."""

import hashlib
import json
import os
import zlib
from datetime import UTC, date, datetime, timedelta
from typing import Any

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from backend.db.models import BacktestRun, CandleSeries, utcnow
from backend.reference import brokers, charges, corporate_actions, session, tax
from backend.services import pattern_scan
from backend.services.indices import BY_SYMBOL as INDEX_DEFS

UNSAVED_DAYS = 30
MAX_UNSAVED = 50  # per user; the oldest unsaved runs go first
MAX_SAVED = 200  # per user
MAX_TAGS = 8


def _ref_version() -> str:
    """Changes whenever any charge, tax, broker, session or adjustment table changes."""
    parts = [
        repr(getattr(m, n))
        for m in (charges, brokers, tax, corporate_actions, session)
        for n in sorted(vars(m))
        if n.isupper()
    ]
    return hashlib.sha256("|".join(parts).encode()).hexdigest()[:16]


REF_VERSION = _ref_version()
# a new deploy may change the engine, so cached (not saved) results are not reused across deploys
CODE_VERSION = os.environ.get("VERCEL_GIT_COMMIT_SHA", "dev")[:12]


def data_version(db: Session, token: str) -> list[list[Any]]:
    """What the result depends on in the DB: the stock's stored series and the Nifty 50 daily."""
    tokens = [token, INDEX_DEFS["NIFTY50"].token]
    rows = db.execute(
        select(
            CandleSeries.token,
            CandleSeries.interval,
            CandleSeries.first_ts,
            CandleSeries.last_ts,
            CandleSeries.count,
        )
        .where(CandleSeries.token.in_(tokens), CandleSeries.interval != pattern_scan.TAIL)
        .order_by(CandleSeries.token, CandleSeries.interval)
    ).all()
    return [list(r) for r in rows]


def cache_key(
    request: dict[str, Any], strategy: dict[str, Any], data: list[list[Any]], today: date
) -> str:
    relative = request.get("period") not in ("custom", "max")
    blob = json.dumps(
        {
            "request": request,
            "strategy": strategy,
            "data": data,
            "today": today.isoformat() if relative else None,
            "ref": REF_VERSION,
            "code": CODE_VERSION,
        },
        sort_keys=True,
        separators=(",", ":"),
        default=str,
    )
    return hashlib.sha256(blob.encode()).hexdigest()


def pack(text: str) -> bytes:
    return zlib.compress(text.encode(), 6)


def unpack(blob: bytes) -> str:
    return zlib.decompress(blob).decode()


def find(db: Session, user_id: int, key: str, now: datetime | None = None) -> BacktestRun | None:
    now = now or utcnow()
    row = db.scalar(
        select(BacktestRun).where(BacktestRun.user_id == user_id, BacktestRun.cache_key == key)
    )
    if row is None or (row.expires_at is not None and _aware(row.expires_at) <= now):
        return None
    row.used_at = now
    if not row.saved:
        row.expires_at = now + timedelta(days=UNSAVED_DAYS)
    return row


def _aware(d: datetime) -> datetime:
    return d if d.tzinfo else d.replace(tzinfo=UTC)


def store(
    db: Session,
    user_id: int,
    key: str,
    *,
    symbol: str,
    strategy_id: str,
    strategy_name: str,
    timeframe: str,
    period: str,
    request: dict[str, Any],
    summary: dict[str, Any],
    result_json: str,
    now: datetime | None = None,
) -> BacktestRun:
    now = now or utcnow()
    row = db.scalar(
        select(BacktestRun).where(BacktestRun.user_id == user_id, BacktestRun.cache_key == key)
    )
    if row is None:
        row = BacktestRun(user_id=user_id, cache_key=key, created_at=now)
        db.add(row)
    row.symbol = symbol
    row.strategy_id = strategy_id
    row.strategy_name = strategy_name[:80]
    row.timeframe = timeframe
    row.period = period
    row.request = json.dumps(request, separators=(",", ":"), default=str)
    row.summary = json.dumps(summary, separators=(",", ":"))
    row.result = pack(result_json)
    row.used_at = now
    if not row.saved:
        row.expires_at = now + timedelta(days=UNSAVED_DAYS)
    db.flush()
    _trim_unsaved(db, user_id)
    return row


def _trim_unsaved(db: Session, user_id: int) -> None:
    keep = (
        select(BacktestRun.id)
        .where(BacktestRun.user_id == user_id, BacktestRun.saved.is_(False))
        .order_by(BacktestRun.used_at.desc(), BacktestRun.id.desc())
        .limit(MAX_UNSAVED)
    )
    db.execute(
        delete(BacktestRun).where(
            BacktestRun.user_id == user_id,
            BacktestRun.saved.is_(False),
            BacktestRun.id.not_in(keep.scalar_subquery()),
        )
    )


def get(db: Session, user_id: int, run_id: int) -> BacktestRun | None:
    row = db.get(BacktestRun, run_id)
    return row if row is not None and row.user_id == user_id else None


def listing(db: Session, user_id: int, saved: bool) -> list[BacktestRun]:
    return list(
        db.scalars(
            select(BacktestRun)
            .where(BacktestRun.user_id == user_id, BacktestRun.saved.is_(saved))
            .order_by(BacktestRun.used_at.desc(), BacktestRun.id.desc())
        )
    )


class SavedLimitError(Exception):
    pass


def clean_tags(tags: list[str]) -> str:
    out: list[str] = []
    for t in tags:
        t = " ".join(t.replace(",", " ").split())[:24].lower()
        if t and t not in out:
            out.append(t)
    return ",".join(out[:MAX_TAGS])


def update(
    db: Session,
    row: BacktestRun,
    *,
    saved: bool | None = None,
    name: str | None = None,
    notes: str | None = None,
    tags: list[str] | None = None,
    now: datetime | None = None,
) -> BacktestRun:
    now = now or utcnow()
    if saved is True and not row.saved:
        count = db.scalar(
            select(func.count())
            .select_from(BacktestRun)
            .where(BacktestRun.user_id == row.user_id, BacktestRun.saved.is_(True))
        )
        if (count or 0) >= MAX_SAVED:
            raise SavedLimitError(f"You can keep up to {MAX_SAVED} saved runs. Delete some first.")
        row.saved, row.expires_at = True, None
    elif saved is False and row.saved:
        row.saved, row.expires_at = False, now + timedelta(days=UNSAVED_DAYS)
    if name is not None:
        row.name = name.strip()[:80]
    if notes is not None:
        row.notes = notes.strip()[:2000]
    if tags is not None:
        row.tags = clean_tags(tags)
    db.flush()
    return row


def purge_expired(db: Session, now: datetime | None = None) -> int:
    """Nightly: drop unsaved runs past their expiry."""
    now = now or utcnow()
    res = db.execute(
        delete(BacktestRun).where(BacktestRun.saved.is_(False), BacktestRun.expires_at <= now)
    )
    return int(res.rowcount or 0)  # type: ignore[attr-defined]
