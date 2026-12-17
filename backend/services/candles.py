"""Candle download (Angel -> compact series in the DB) and reads."""

from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

from sqlalchemy import inspect, select
from sqlalchemy.orm import Session, defer
from sqlalchemy.orm.attributes import set_committed_value

from backend.db.models import CandleSeries, utcnow
from backend.integrations.angel import AngelClient
from backend.services import blob_cache, series, storage
from backend.services.series import Bar

IST = ZoneInfo("Asia/Kolkata")


@dataclass(frozen=True)
class FetchSpec:
    angel: str  # Angel interval name
    max_days: int  # days per request (Angel limit, with margin)
    keep_days: int  # history kept in the DB


STORED: dict[str, FetchSpec] = {
    "1d": FetchSpec("ONE_DAY", 1990, 15 * 366 + 7),
    "1h": FetchSpec("ONE_HOUR", 395, 2 * 366),
    "15m": FetchSpec("FIFTEEN_MINUTE", 195, 183),
}
LIVE_5M = FetchSpec("FIVE_MINUTE", 95, 0)
BACKFILL_SLACK = 7 * 86400  # newly listed stocks start later; a week of slack avoids refetching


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


CACHE_KIND = "candles"
_NO_DATA = [defer(CandleSeries.data)]


def _meta(db: Session, token: str, interval: str) -> CandleSeries | None:
    """The row without its blob (enough to see if it exists, how fresh it is, or to replace it)."""
    return db.get(CandleSeries, (token, interval), options=_NO_DATA)


def _from_disk(row: CandleSeries) -> bool:
    """Fill a row whose blob is not loaded from the runner's copy; False when there is none."""
    if "data" not in inspect(row).unloaded:
        return True
    blob = blob_cache.get(CACHE_KIND, (row.token, row.interval), row.updated_at)
    if blob is None:
        return False
    set_committed_value(row, "data", blob)
    return True


def _row(db: Session, token: str, interval: str) -> CandleSeries | None:
    """The row with its blob: on a job runner from its disk copy while current, else the DB."""
    if blob_cache.folder() is None:
        return db.get(CandleSeries, (token, interval))
    row = _meta(db, token, interval)
    if row is not None and not _from_disk(row):
        blob_cache.put(CACHE_KIND, (token, interval), row.updated_at, row.data)  # loads it
    return row


def load(db: Session, token: str, interval: str) -> list[Bar] | None:
    row = _row(db, token, interval)
    return series.decode(row.data) if row else None


def save(
    db: Session, token: str, interval: str, bars: list[Bar], fetched_from: int | None = None
) -> None:
    if not bars:
        return
    row = _meta(db, token, interval)
    blob = series.encode(bars)
    if row is None:
        row = CandleSeries(token=token, interval=interval)
        db.add(row)
    row.data = blob
    row.count = len(bars)
    row.first_ts = bars[0].ts
    row.last_ts = bars[-1].ts
    row.updated_at = utcnow()
    if fetched_from is not None:
        row.fetched_from = fetched_from
    blob_cache.put(CACHE_KIND, (token, interval), row.updated_at, blob)


def _cutoff(spec: FetchSpec, today: date) -> int:
    start = today - timedelta(days=spec.keep_days)
    return int(datetime(start.year, start.month, start.day, tzinfo=IST).timestamp())


def sync_interval(
    db: Session, client: AngelClient, token: str, interval: str, today: date, exchange: str = "NSE"
) -> int:
    """Fetch what is missing: full history the first time, then from the last stored day
    (that day is fetched again so a partial candle gets corrected)."""
    spec = STORED[interval]
    row = _row(db, token, interval)
    old = series.decode(row.data) if row else []
    want_from = today - timedelta(days=spec.keep_days)
    start = series.ist(old[-1].ts).date() if old else want_from
    new = fetch(client, exchange, token, spec, start, today)
    have_from = (row.fetched_from or row.first_ts) if row else None
    if have_from is not None and have_from > _cutoff(spec, today) + BACKFILL_SLACK:
        # history window grew (e.g. 5y -> 15y daily): fetch the older part once
        new += fetch(client, exchange, token, spec, want_from, series.ist(have_from).date())
    merged = series.since(series.merge(old, new), _cutoff(spec, today))
    save(db, token, interval, merged, fetched_from=_cutoff(spec, today))
    return len(new)


def fetch_recent(
    client: AngelClient, token: str, interval: str, today: date, days: int
) -> list[Bar]:
    """The last `days` (at most the stored length) straight from Angel; never saved."""
    spec = STORED[interval]
    return fetch(
        client, "NSE", token, spec, today - timedelta(days=min(days, spec.keep_days)), today
    )


def fetch_history(client: AngelClient, token: str, interval: str, today: date) -> list[Bar]:
    """Full stored-length history straight from Angel, not saved (view-only mode)."""
    spec = STORED[interval]
    return fetch(client, "NSE", token, spec, today - timedelta(days=spec.keep_days), today)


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
    has_hourly = _meta(db, token, "1h") is not None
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
    row = _meta(db, token, "15m")
    daily = _meta(db, token, "1d")
    if row is None or daily is None:
        return False
    updated = row.updated_at if row.updated_at.tzinfo else row.updated_at.replace(tzinfo=UTC)
    closed = datetime(
        last_trading_day.year, last_trading_day.month, last_trading_day.day, 15, 45, tzinfo=IST
    )
    # history window grew (5y -> 15y daily) and the older part was never fetched
    backfill = (daily.fetched_from or daily.first_ts) > _cutoff(
        STORED["1d"], last_trading_day
    ) + BACKFILL_SLACK
    return (
        series.ist(daily.last_ts).date() >= last_trading_day and updated >= closed and not backfill
    )


def prefetch(
    db: Session, tokens: list[str], intervals: tuple[str, ...] | None = None
) -> list[CandleSeries]:
    """Load every stored series of these stocks in one query. The jobs run far from the
    database (~250 ms a round trip), and the later db.get calls are then served from the
    session instead of one query each. Keep the returned list while using them: the
    session only holds weak references."""
    if not tokens:
        return []
    cached = blob_cache.folder() is not None
    q = select(CandleSeries).where(CandleSeries.token.in_(tokens))
    if intervals:
        q = q.where(CandleSeries.interval.in_(intervals))
    if cached:
        q = q.options(*_NO_DATA)
    rows = list(db.scalars(q))
    if cached:
        # on a runner: only the blobs that changed since its disk copy
        by_interval: dict[str, dict[str, CandleSeries]] = {}
        for r in rows:
            if not _from_disk(r):
                by_interval.setdefault(r.interval, {})[r.token] = r
        for interval, want in by_interval.items():
            fetch = select(CandleSeries.token, CandleSeries.data).where(
                CandleSeries.interval == interval, CandleSeries.token.in_(want)
            )
            for token, blob in db.execute(fetch):
                r = want[token]
                set_committed_value(r, "data", blob)
                blob_cache.put(CACHE_KIND, (token, interval), r.updated_at, blob)
    return rows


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
    return _meta(db, token, interval) is not None


_close_cache: dict[tuple[str, date], int | None] = {}
TAIL = "1d_tail"  # the last daily candles of each stock, kept small by the pattern scan


def _close(bars: list[Bar], day: date) -> int | None:
    found = None
    for b in bars:
        if series.ist(b.ts).date() > day:
            break
        found = b.c
    return found


def closes_on(db: Session, tokens: list[str], day: date) -> dict[str, int | None]:
    """Close (paise) of each stock on `day` or the last session before it; cached per process.
    Read from the short tail series (~1 KB each) in one query; the long daily series only when
    the day is older than the tail."""
    todo = [t for t in tokens if (t, day) not in _close_cache]
    if todo:
        q = select(CandleSeries.token, CandleSeries.data).where(
            CandleSeries.interval == TAIL, CandleSeries.token.in_(todo)
        )
        for token, blob in db.execute(q):
            bars = series.decode(blob)
            if bars and series.ist(bars[0].ts).date() <= day <= series.ist(bars[-1].ts).date():
                _close_cache[(token, day)] = _close(bars, day)
        for t in todo:
            if (t, day) not in _close_cache:
                _close_cache[(t, day)] = _close(load(db, t, "1d") or [], day)
    return {t: _close_cache[(t, day)] for t in tokens}


ON_DEMAND_THROTTLE = 0.35  # seconds between Angel calls when filling a stock on first view


def stored_or_fill(
    db: Session, client: Callable[[], AngelClient], token: str, interval: str, today: date
) -> tuple[list[Bar], bool]:
    """Stored candles, downloading the stock on its first view.

    Returns (bars, filled_now). Near the storage limit the download is shown but not saved;
    after a saved download the cache is trimmed back under its cap.
    """
    storage.touch(db, token)
    stored = load(db, token, interval)
    if stored is not None:
        return stored, False
    angel = client()
    angel.throttle(ON_DEMAND_THROTTLE)
    if storage.view_only(db):
        return fetch_history(angel, token, interval, today), True
    sync_instrument(db, angel, token, today)
    storage.evict_cache(db)
    return load(db, token, interval) or [], True
