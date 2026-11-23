"""Daily candle download (Angel -> DB) and reads."""

from dataclasses import dataclass
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from backend.angel import AngelClient
from backend.instruments import Instrument
from backend.models import Candle

IST = ZoneInfo("Asia/Kolkata")
HISTORY_YEARS = 5
CHUNK_DAYS = 1900  # Angel allows up to 2000 days per daily request


@dataclass(frozen=True)
class SyncResult:
    fetched: int
    first: date | None
    last: date | None


def parse_row(row: list[Any]) -> dict[str, Any]:
    ts, o, h, low, c, v = row[:6]
    return {
        "day": datetime.fromisoformat(str(ts)).astimezone(IST).date(),
        "open": Decimal(str(o)),
        "high": Decimal(str(h)),
        "low": Decimal(str(low)),
        "close": Decimal(str(c)),
        "volume": int(v),
    }


def chunks(start: date, end: date) -> list[tuple[date, date]]:
    out = []
    cur = start
    while cur <= end:
        stop = min(cur + timedelta(days=CHUNK_DAYS - 1), end)
        out.append((cur, stop))
        cur = stop + timedelta(days=1)
    return out


def last_day(db: Session, inst: Instrument) -> date | None:
    q = select(func.max(Candle.day)).where(
        Candle.exchange == inst.exchange, Candle.symbol_token == inst.symbol_token
    )
    return db.scalar(q)


def upsert(db: Session, inst: Instrument, rows: list[dict[str, Any]]) -> None:
    if not rows:
        return
    values = [{"exchange": inst.exchange, "symbol_token": inst.symbol_token, **r} for r in rows]
    dialect = db.get_bind().dialect.name
    stmt = (pg_insert if dialect == "postgresql" else sqlite_insert)(Candle).values(values)
    cols = ("open", "high", "low", "close", "volume")
    db.execute(
        stmt.on_conflict_do_update(
            index_elements=["exchange", "symbol_token", "day"],
            set_={c: stmt.excluded[c] for c in cols},
        )
    )


def sync(db: Session, client: AngelClient, inst: Instrument, today: date) -> SyncResult:
    """Fetch only what is missing: full history first time, then from the last stored day."""
    latest = last_day(db, inst)
    start = latest or today.replace(year=today.year - HISTORY_YEARS)
    fetched = 0
    for a, b in chunks(start, today):
        raw = client.candles(
            inst.exchange,
            inst.symbol_token,
            "ONE_DAY",
            # daily candles are stamped 00:00 IST, so ask for whole days
            f"{a:%Y-%m-%d} 00:00",
            f"{b:%Y-%m-%d} 23:59",
        )
        rows = [parse_row(r) for r in raw]
        upsert(db, inst, rows)
        fetched += len(rows)
    db.commit()
    first = db.scalar(
        select(func.min(Candle.day)).where(
            Candle.exchange == inst.exchange, Candle.symbol_token == inst.symbol_token
        )
    )
    return SyncResult(fetched=fetched, first=first, last=last_day(db, inst))


def read(db: Session, inst: Instrument) -> list[Candle]:
    q = (
        select(Candle)
        .where(Candle.exchange == inst.exchange, Candle.symbol_token == inst.symbol_token)
        .order_by(Candle.day)
    )
    return list(db.scalars(q))
