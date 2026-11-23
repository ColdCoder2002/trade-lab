"""Candle download (Angel -> compact series in the DB) and reads."""

from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.db.models import CandleSeries, utcnow
from backend.integrations.angel import AngelClient
from backend.services import series
from backend.services.series import Bar

IST = ZoneInfo("Asia/Kolkata")


@dataclass(frozen=True)
class FetchSpec:
    angel: str  # Angel interval name
    max_days: int  # days per request (Angel limit, with margin)
    keep_days: int  # history kept in the DB


STORED: dict[str, FetchSpec] = {
    "1d": FetchSpec("ONE_DAY", 1990, 5 * 366 + 7),
    "1h": FetchSpec("ONE_HOUR", 395, 2 * 366),
    "15m": FetchSpec("FIFTEEN_MINUTE", 195, 183),
}
LIVE_5M = FetchSpec("FIVE_MINUTE", 95, 0)


def chunks(start: date, end: date, max_days: int) -> list[tuple[date, date]]:
    out = []
    cur = start
    while cur <= end:
        stop = min(cur + timedelta(days=max_days - 1), end)
        out.append((cur, stop))
        cur = stop + timedelta(days=1)
    return out


def fetch(
    client: AngelClient, exchange: str, token: str, spec: FetchSpec, start: date, end: date
) -> list[Bar]:
    bars: list[Bar] = []
    for a, b in chunks(start, end, spec.max_days):
        raw = client.candles(
            exchange, token, spec.angel, f"{a:%Y-%m-%d} 00:00", f"{b:%Y-%m-%d} 23:59"
        )
        bars.extend(series.parse_angel_row(r) for r in raw)
    return series.merge([], bars)


def load(db: Session, token: str, interval: str) -> list[Bar] | None:
    row = db.get(CandleSeries, (token, interval))
    return series.decode(row.data) if row else None


def save(db: Session, token: str, interval: str, bars: list[Bar]) -> None:
    if not bars:
        return
    row = db.get(CandleSeries, (token, interval))
    blob = series.encode(bars)
    if row is None:
        row = CandleSeries(token=token, interval=interval)
        db.add(row)
    row.data = blob
    row.count = len(bars)
    row.first_ts = bars[0].ts
    row.last_ts = bars[-1].ts
    row.updated_at = utcnow()


def _cutoff(spec: FetchSpec, today: date) -> int:
    start = today - timedelta(days=spec.keep_days)
    return int(datetime(start.year, start.month, start.day, tzinfo=IST).timestamp())


def sync_interval(
    db: Session, client: AngelClient, token: str, interval: str, today: date, exchange: str = "NSE"
) -> int:
    """Fetch what is missing: full history the first time, then from the last stored day
    (that day is fetched again so a partial candle gets corrected)."""
    spec = STORED[interval]
    old = load(db, token, interval) or []
    start = series.ist(old[-1].ts).date() if old else today - timedelta(days=spec.keep_days)
    new = fetch(client, exchange, token, spec, start, today)
    merged = series.since(series.merge(old, new), _cutoff(spec, today))
    save(db, token, interval, merged)
    return len(new)


def rebuild_hourly_tail(db: Session, token: str, today: date) -> int:
    """Extend the 1h series from the stored 15m candles (no Angel call)."""
    hourly = load(db, token, "1h")
    quarter = load(db, token, "15m")
    if not hourly or not quarter:
        return 0
    from_ts = series.day_start_ts(hourly[-1].ts)
    tail = series.intraday([b for b in quarter if b.ts >= from_ts], 60)
    merged = series.since(series.merge(hourly, tail), _cutoff(STORED["1h"], today))
    save(db, token, "1h", merged)
    return len(tail)


@dataclass(frozen=True)
class SyncResult:
    daily: int
    hourly: int
    quarter: int
    first: date | None
    last: date | None


def sync_instrument(db: Session, client: AngelClient, token: str, today: date) -> SyncResult:
    """Daily + 15m from Angel; 1h from Angel only the first time, later built from 15m."""
    daily = sync_interval(db, client, token, "1d", today)
    has_hourly = db.get(CandleSeries, (token, "1h")) is not None
    quarter = sync_interval(db, client, token, "15m", today)
    if has_hourly:
        hourly = rebuild_hourly_tail(db, token, today)
    else:
        hourly = sync_interval(db, client, token, "1h", today)
    db.commit()
    bars = load(db, token, "1d") or []
    first = series.ist(bars[0].ts).date() if bars else None
    last = series.ist(bars[-1].ts).date() if bars else None
    return SyncResult(daily, hourly, quarter, first, last)


def is_fresh(db: Session, token: str, last_trading_day: date) -> bool:
    """Already synced after the last session closed (lets a rerun skip it)."""
    row = db.get(CandleSeries, (token, "15m"))
    daily = db.get(CandleSeries, (token, "1d"))
    if row is None or daily is None:
        return False
    updated = row.updated_at if row.updated_at.tzinfo else row.updated_at.replace(tzinfo=UTC)
    closed = datetime(
        last_trading_day.year, last_trading_day.month, last_trading_day.day, 15, 45, tzinfo=IST
    )
    return series.ist(daily.last_ts).date() >= last_trading_day and updated >= closed


def cached_tokens(db: Session) -> list[str]:
    return list(db.scalars(select(CandleSeries.token).where(CandleSeries.interval == "1d")))


@dataclass(frozen=True)
class DailyBar:
    day: date
    open: Decimal
    high: Decimal
    low: Decimal
    close: Decimal
    volume: int


def _rupees(p: int) -> Decimal:
    return Decimal(p).scaleb(-2)


def daily_bars(db: Session, token: str) -> list[DailyBar]:
    return [
        DailyBar(
            day=series.ist(b.ts).date(),
            open=_rupees(b.o),
            high=_rupees(b.h),
            low=_rupees(b.low),
            close=_rupees(b.c),
            volume=b.v,
        )
        for b in load(db, token, "1d") or []
    ]


def has_series(db: Session, token: str, interval: str) -> bool:
    return db.get(CandleSeries, (token, interval)) is not None


_close_cache: dict[tuple[str, date], int | None] = {}


def close_on(db: Session, token: str, day: date) -> int | None:
    """Close (paise) on `day` or the last session before it; cached per process."""
    key = (token, day)
    if key not in _close_cache:
        bars = load(db, token, "1d") or []
        found = None
        for b in bars:
            if series.ist(b.ts).date() > day:
                break
            found = b.c
        _close_cache[key] = found
    return _close_cache[key]
