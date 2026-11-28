"""System status for logged-in users: storage meter and how fresh reference data is."""

from datetime import date, datetime, timedelta

from fastapi import APIRouter
from pydantic import BaseModel
from sqlalchemy import func, select

from backend.api.deps import Db, Found
from backend.db.models import CandleSeries, Instrument, MtfMargin
from backend.reference import charges
from backend.services import board, delivery, holidays, pattern_scan, storage, updates, weights

router = APIRouter(prefix="/api/system")


class AreaOut(BaseModel):
    name: str
    used_mb: float
    budget_mb: float


class DatasetOut(BaseModel):
    name: str
    as_of: str
    stale: bool


class VerifiedOut(BaseModel):
    key: str
    name: str
    verified_on: str
    days: int
    max_age_days: int
    due: bool
    check: str


class SystemOut(BaseModel):
    db_mb: float
    limit_mb: float
    free_mb: float
    keep_free_mb: float
    ok: bool
    view_only: bool
    cached_stocks: int
    areas: list[AreaOut]
    datasets: list[DatasetOut]
    verified: list[VerifiedOut]


def _mb(b: int) -> float:
    return round(b / storage.MB, 1)


def _iso(d: date | datetime | None) -> str:
    return d.date().isoformat() if isinstance(d, datetime) else d.isoformat() if d else "never"


@router.get("/status", response_model=SystemOut)
def status(_: Found, db: Db) -> SystemOut:
    rep = storage.report(db)
    today = date.today()
    last_year = holidays.last_covered_year()
    synced = db.scalar(select(func.max(CandleSeries.updated_at)))
    master = db.scalar(select(func.max(Instrument.updated_at)))
    nifty = weights.SNAPSHOTS["NIFTY50"]
    datasets = [
        DatasetOut(
            name="Holiday calendar",
            as_of=f"covers {last_year}",
            stale=(today + timedelta(days=31)).year > last_year,
        ),
        DatasetOut(name="Candles (last sync)", as_of=_iso(synced), stale=synced is None),
        DatasetOut(name="Instrument master", as_of=_iso(master), stale=master is None),
        DatasetOut(
            name="Nifty 50 weights",
            as_of=nifty.as_of.isoformat(),
            stale=(today - nifty.as_of).days > 200,  # NSE rebalances every ~6 months
        ),
        DatasetOut(
            name="Charges (latest change)",
            as_of=charges.EXCHANGE.latest[0].isoformat(),
            stale=False,
        ),
    ]
    # Nightly / daily jobs: stale when more than 4 days old (covers weekends and a holiday).
    board_day = board.latest_day(db)
    pattern_day = pattern_scan.latest_day(db)
    mtf_day = db.scalar(select(func.max(MtfMargin.day)))
    delivery_day = delivery.latest_day(db)
    for name, day in (
        ("Signal Board (last board day)", board_day),
        ("Candle pattern scan", pattern_day),
        ("MTF margins (NSE VaR file)", mtf_day),
        ("Delivery data (NSE daily file)", delivery_day),
    ):
        datasets.append(
            DatasetOut(name=name, as_of=_iso(day), stale=day is None or (today - day).days > 4)
        )
    return SystemOut(
        db_mb=_mb(rep.db_bytes),
        limit_mb=_mb(rep.limit_bytes),
        free_mb=_mb(rep.free_bytes),
        keep_free_mb=_mb(rep.keep_free_bytes),
        ok=rep.ok,
        view_only=rep.view_only,
        cached_stocks=rep.cached_stocks,
        areas=[
            AreaOut(name=a.name, used_mb=_mb(a.used_bytes), budget_mb=_mb(a.budget_bytes))
            for a in rep.areas
        ],
        datasets=datasets,
        verified=[
            VerifiedOut(
                key=i.source.key,
                name=i.source.name,
                verified_on=i.source.verified_on.isoformat(),
                days=i.days,
                max_age_days=i.source.max_age_days,
                due=i.due,
                check=i.source.check,
            )
            for i in updates.items(today)
        ],
    )
