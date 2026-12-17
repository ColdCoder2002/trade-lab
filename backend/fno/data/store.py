"""F&O tables: contracts and recorded series (candles + open interest)."""

import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from backend.db.models import FnoContract, FnoSeries, utcnow
from backend.fno.data import points
from backend.fno.data.contracts import Contract
from backend.integrations.angel import AngelClient
from backend.services import series
from backend.services.candles import chunks
from backend.services.series import Bar

IST = ZoneInfo("Asia/Kolkata")
CLOSED_AT = (15, 35)  # after this, the day's candles are final


@dataclass(frozen=True)
class Interval:
    angel: str
    max_days: int  # Angel's limit per request, with margin


INTERVALS: dict[str, Interval] = {
    "1m": Interval("ONE_MINUTE", 29),
    "5m": Interval("FIVE_MINUTE", 95),
    "1d": Interval("ONE_DAY", 1990),
}


# ---------- contracts ----------


def replace_contracts(db: Session, items: list[Contract], today: date) -> tuple[int, int]:
    """Upsert today's contracts; drop expired ones we never recorded. Returns (saved, dropped)."""
    now = utcnow()
    rows = [
        {
            "token": c.token,
            "exchange": c.exchange,
            "underlying": c.underlying,
            "symbol": c.symbol,
            "kind": c.kind,
            "expiry": c.expiry,
            "strike": c.strike,
            "lot_size": c.lot_size,
            "tick": c.tick,
            "updated_at": now,
        }
        for c in items
    ]
    insert = pg_insert if db.get_bind().dialect.name == "postgresql" else sqlite_insert
    cols = ("exchange", "underlying", "symbol", "kind", "expiry", "strike", "lot_size", "tick")
    for start in range(0, len(rows), 1000):
        stmt = insert(FnoContract).values(rows[start : start + 1000])
        db.execute(
            stmt.on_conflict_do_update(
                index_elements=["token"],
                set_={c: stmt.excluded[c] for c in (*cols, "updated_at")},
            )
        )
    recorded = select(FnoSeries.token)
    res = db.execute(
        delete(FnoContract).where(FnoContract.expiry < today, FnoContract.token.not_in(recorded))
    )
    db.commit()
    clear_cache()
    return len(rows), int(getattr(res, "rowcount", 0) or 0)


def _contract(r: FnoContract) -> Contract:
    return Contract(
        token=r.token,
        exchange=r.exchange,
        underlying=r.underlying,
        symbol=r.symbol,
        kind=r.kind,  # type: ignore[arg-type]
        expiry=r.expiry,
        strike=r.strike,
        lot_size=r.lot_size,
        tick=r.tick,
    )


def contracts(db: Session, underlying: str, from_expiry: date | None = None) -> list[Contract]:
    q = select(FnoContract).where(FnoContract.underlying == underlying)
    if from_expiry is not None:
        q = q.where(FnoContract.expiry >= from_expiry)
    return [_contract(r) for r in db.scalars(q)]


_CACHE: dict[tuple[object, ...], tuple[float, object]] = {}
CACHE_S = 300  # contracts change once a day (scrip master after the close)


def _cached[T](key: tuple[object, ...], load: Callable[[], T]) -> T:
    hit = _CACHE.get(key)
    if hit and time.monotonic() - hit[0] < CACHE_S:
        return hit[1]  # type: ignore[return-value]
    value = load()
    _CACHE[key] = (time.monotonic(), value)
    return value


def clear_cache() -> None:
    _CACHE.clear()


def option_expiries(db: Session, underlying: str, today: date) -> list[date]:
    def load() -> list[date]:
        q = (
            select(FnoContract.expiry)
            .where(
                FnoContract.underlying == underlying,
                FnoContract.kind != "FUT",
                FnoContract.expiry >= today,
            )
            .distinct()
        )
        return sorted(db.scalars(q))

    return _cached(("exp", underlying, today), load)


def chain_contracts(db: Session, underlying: str, expiry: date, today: date) -> list[Contract]:
    """The options of one expiry plus the live futures."""

    def load() -> list[Contract]:
        q = select(FnoContract).where(
            FnoContract.underlying == underlying,
            FnoContract.expiry >= today,
            (FnoContract.expiry == expiry) | (FnoContract.kind == "FUT"),
        )
        return [_contract(r) for r in db.scalars(q)]

    return _cached(("chain", underlying, expiry, today), load)


def futures(db: Session, underlying: str, today: date) -> list[Contract]:
    """The live futures only (a few rows, not every listed option)."""

    def load() -> list[Contract]:
        q = select(FnoContract).where(
            FnoContract.underlying == underlying,
            FnoContract.kind == "FUT",
            FnoContract.expiry >= today,
        )
        return [_contract(r) for r in db.scalars(q)]

    return _cached(("fut", underlying, today), load)


# ---------- series ----------


def load(db: Session, token: str, interval: str) -> list[Bar]:
    row = db.get(FnoSeries, (token, interval))
    return series.decode(row.data) if row else []


def load_oi(db: Session, token: str, interval: str) -> list[points.Point]:
    return load_oi_many(db, [token], interval).get(token, [])


def load_oi_many(db: Session, tokens: list[str], interval: str) -> dict[str, list[points.Point]]:
    """Open interest of these contracts in one query, without their candles."""
    if not tokens:
        return {}
    q = select(FnoSeries.token, FnoSeries.oi).where(
        FnoSeries.interval == interval, FnoSeries.token.in_(tokens), FnoSeries.oi.is_not(None)
    )
    return {token: points.decode(oi) for token, oi in db.execute(q) if oi}


def closed_at(day: date) -> datetime:
    return datetime(day.year, day.month, day.day, *CLOSED_AT, tzinfo=IST)


def is_current(row: FnoSeries | None, last_closed: date) -> bool:
    """Holds every candle up to the last finished session."""
    if row is None or row.filled_to < last_closed:
        return False
    updated = row.updated_at if row.updated_at.tzinfo else row.updated_at.replace(tzinfo=IST)
    return updated >= closed_at(last_closed)


def oi_points(raw: list[tuple[str, int]]) -> list[points.Point]:
    return [(int(datetime.fromisoformat(t).timestamp()), oi) for t, oi in raw]


@dataclass(frozen=True)
class Target:
    token: str
    exchange: str
    interval: str
    start: date  # oldest day wanted
    with_oi: bool = False


def sync(db: Session, client: AngelClient, t: Target, today: date, deadline: float) -> bool:
    """Fetch what is missing in Angel-sized chunks, oldest first (the last stored day again, so
    a partial day gets corrected). Saves progress even when it stops early or Angel fails.
    Returns True when the series is filled up to today."""
    spec = INTERVALS[t.interval]
    row = db.get(FnoSeries, (t.token, t.interval))
    bars = series.decode(row.data) if row else []
    oi = points.decode(row.oi) if row and row.oi else []
    start = max(row.filled_to, t.start) if row else t.start
    filled: date | None = None
    done = True
    try:
        for a, b in chunks(start, today, spec.max_days):
            if time.monotonic() > deadline:
                done = False
                break
            span = (f"{a:%Y-%m-%d} 00:00", f"{b:%Y-%m-%d} 23:59")
            raw = t.exchange, t.token, spec.angel, *span
            bars = series.merge(bars, [series.parse_angel_row(r) for r in client.candles(*raw)])
            if t.with_oi:
                oi = points.merge(oi, oi_points(client.open_interest(*raw)))
            filled = b
    finally:
        if filled is not None:
            _save(db, row, t, bars, oi, filled)
    return done


def _save(
    db: Session,
    row: FnoSeries | None,
    t: Target,
    bars: list[Bar],
    oi: list[points.Point],
    filled: date,
) -> None:
    if row is None:
        row = FnoSeries(token=t.token, interval=t.interval, exchange=t.exchange)
        db.add(row)
    row.data = series.encode(bars)
    row.oi = points.encode(oi) if t.with_oi else None
    row.count = len(bars)
    row.first_ts = bars[0].ts if bars else None
    row.last_ts = bars[-1].ts if bars else None
    row.filled_to = filled
    row.updated_at = utcnow()
    db.commit()


def recorded_tokens(db: Session, interval: str) -> set[str]:
    return set(db.scalars(select(FnoSeries.token).where(FnoSeries.interval == interval)))


def days_before(day: date, n: int) -> date:
    return day - timedelta(days=n)
