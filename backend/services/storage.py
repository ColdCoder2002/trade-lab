"""Storage budget: keep at least 100 MB of the database's 500 MB free.

Candles of stocks outside the preload set are a cache: when it grows past its cap, the
stocks opened longest ago lose their candles (they download again on the next view).
Pinned stocks (watchlists, drawings, paper orders and trades) never do.
Only candles are evicted; drawings, trades and runs live in other tables.
"""

from dataclasses import dataclass
from datetime import datetime, timedelta

from sqlalchemy import delete, func, select, text
from sqlalchemy.orm import Session

from backend.db.models import (
    CandleSeries,
    CandleUsage,
    Drawing,
    Instrument,
    PaperFill,
    PaperOrder,
    WatchlistItem,
    utcnow,
)
from backend.services import instruments

MB = 1024 * 1024
DB_LIMIT = 500 * MB
KEEP_FREE = 100 * MB
VIEW_ONLY_AT = DB_LIMIT - KEEP_FREE  # above this, new stocks are shown but not stored
CACHE_CAP = 80 * MB
TOUCH_EVERY = timedelta(hours=1)

# planned share of the 500 MB per area (shown on the system page), sized on 2026-11-29 from
# what each area really used plus its growth; together they add up to VIEW_ONLY_AT
BUDGET_MB: dict[str, int] = {
    "preload_candles": 90,  # 51 MB; grows with every day of candles and new index members
    "cached_candles": 80,  # = CACHE_CAP, ~730 searched stocks before the oldest are evicted
    "backtests": 15,  # 1 MB; unsaved runs expire after 30 days
    "paper_trading": 15,  # 0.2 MB
    "patterns": 20,  # 2 MB; board + pattern hits kept 90 days, journal grows slowly
    "app": 15,  # 1.6 MB
    "delivery": 60,  # 13 MB of data (~32 MB on disk after rewrites), +~5 MB a year, BSE later
    # Nifty index 5m + 1m since 2021, VIX, near futures, options ATM +/- 10 (added 2026-12-02)
    "fno_data": 25,
    "overhead": 80,  # 23 MB; indexes, catalog, free space inside tables
}


def _is_postgres(db: Session) -> bool:
    return db.get_bind().dialect.name == "postgresql"


def candle_bytes(db: Session) -> dict[str, int]:
    rows = db.execute(
        select(CandleSeries.token, func.sum(func.length(CandleSeries.data))).group_by(
            CandleSeries.token
        )
    )
    return {token: int(size or 0) for token, size in rows}


def db_bytes(db: Session) -> int:
    if _is_postgres(db):
        return int(db.scalar(text("select pg_database_size(current_database())")) or 0)
    return sum(candle_bytes(db).values())  # tests (SQLite): candles are what matters


def view_only(db: Session) -> bool:
    return db_bytes(db) >= VIEW_ONLY_AT


def pinned_tokens(db: Session) -> set[str]:
    pinned = set(instruments.preload_tokens(db))
    pinned |= set(db.scalars(select(WatchlistItem.token)))
    drawn = select(Instrument.token).where(Instrument.symbol.in_(select(Drawing.symbol)))
    pinned |= set(db.scalars(drawn))
    pinned |= set(
        db.scalars(select(PaperOrder.token).where(PaperOrder.status.in_(("OPEN", "TRIGGERED"))))
    )
    pinned |= set(db.scalars(select(PaperFill.token).distinct()))  # positions and holdings
    return pinned


def touch(db: Session, token: str, now: datetime | None = None) -> None:
    """Remember that a stock was opened (at most one write per hour per stock)."""
    now = now or utcnow()
    row = db.get(CandleUsage, token)
    if row is None:
        db.add(CandleUsage(token=token, last_viewed_at=now))
    else:
        seen = row.last_viewed_at
        if seen.tzinfo is None:
            seen = seen.replace(tzinfo=now.tzinfo)
        if now - seen < TOUCH_EVERY:
            return
        row.last_viewed_at = now
    db.commit()


def evict_cache(db: Session, cap: int = CACHE_CAP) -> list[str]:
    """Drop candles of the least recently opened unpinned stocks until the cache fits."""
    sizes = candle_bytes(db)
    pinned = pinned_tokens(db)
    cached = {t: s for t, s in sizes.items() if t not in pinned}
    total = sum(cached.values())
    if total <= cap:
        return []
    seen = dict(db.execute(select(CandleUsage.token, CandleUsage.last_viewed_at)).all())
    oldest_first = sorted(cached, key=lambda t: seen[t].timestamp() if t in seen else 0.0)
    removed: list[str] = []
    for token in oldest_first:
        if total <= cap:
            break
        db.execute(delete(CandleSeries).where(CandleSeries.token == token))
        db.execute(delete(CandleUsage).where(CandleUsage.token == token))
        total -= cached[token]
        removed.append(token)
    db.commit()
    return removed


@dataclass(frozen=True)
class Area:
    name: str
    used_bytes: int
    budget_bytes: int


@dataclass(frozen=True)
class Report:
    db_bytes: int
    limit_bytes: int
    keep_free_bytes: int
    view_only: bool
    cached_stocks: int
    areas: list[Area]

    @property
    def free_bytes(self) -> int:
        return self.limit_bytes - self.db_bytes

    @property
    def ok(self) -> bool:
        return self.free_bytes >= self.keep_free_bytes


APP_TABLES = (
    "users",
    "auth_sessions",
    "login_failures",
    "audit_events",
    "instruments",
    "index_members",
    "recent_views",
    "watchlists",
    "watchlist_items",
    "drawings",
    "candle_usage",
    "broker_profiles",
)
RUN_TABLES = ("backtest_runs",)
DELIVERY_TABLES = ("delivery_series",)
FNO_TABLES = ("fno_series", "fno_contracts")
PAPER_TABLES = ("paper_accounts", "paper_orders", "paper_fills", "paper_auto")
BOARD_TABLES = (
    "board_rows",
    "board_days",
    "strategy_proven",
    "index_snapshots",
    "journal_entries",
    "journal_changes",
    "pattern_hits",
)


def _table_bytes(db: Session, tables: tuple[str, ...]) -> int:
    if not _is_postgres(db):
        return 0
    total = 0
    for name in tables:
        size = db.scalar(text("select pg_total_relation_size(to_regclass(:t))"), {"t": name})
        total += int(size or 0)
    return total


def report(db: Session) -> Report:
    sizes = candle_bytes(db)
    preload = set(instruments.preload_tokens(db))
    pre = sum(s for t, s in sizes.items() if t in preload)
    cache = {t: s for t, s in sizes.items() if t not in preload}
    used = db_bytes(db)
    app = _table_bytes(db, APP_TABLES)
    backtests = _table_bytes(db, RUN_TABLES)
    patterns = _table_bytes(db, BOARD_TABLES)
    paper = _table_bytes(db, PAPER_TABLES)
    deliv = _table_bytes(db, DELIVERY_TABLES)
    fno = _table_bytes(db, FNO_TABLES)
    known = pre + sum(cache.values()) + app + backtests + patterns + paper + deliv + fno
    used_by = {
        "preload_candles": pre,
        "cached_candles": sum(cache.values()),
        "backtests": backtests,
        "paper_trading": paper,
        "patterns": patterns,
        "app": app,
        "delivery": deliv,
        "fno_data": fno,
        "overhead": max(used - known, 0),
    }
    return Report(
        db_bytes=used,
        limit_bytes=DB_LIMIT,
        keep_free_bytes=KEEP_FREE,
        view_only=used >= VIEW_ONLY_AT,
        cached_stocks=len(cache),
        areas=[Area(k, used_by[k], v * MB) for k, v in BUDGET_MB.items()],
    )
