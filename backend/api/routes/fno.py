"""F&O data: daily jobs (cron secret) and the data health page (logged-in users)."""

import logging
import time
from datetime import date, datetime
from decimal import Decimal
from typing import Any, Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from backend.api.deps import Angel, Db, Found, config_or_503
from backend.api.routes.cron import BULK_THROTTLE, require_cron
from backend.core import config
from backend.fno import config as fno_config
from backend.fno.data import contracts as cx
from backend.fno.data import jobs, store
from backend.integrations.angel import AngelClient
from backend.services import api_keys, holidays, sessions

log = logging.getLogger("trade_lab.fno")
IST = ZoneInfo("Asia/Kolkata")

router = APIRouter()


def _now() -> datetime:
    return datetime.now(IST)


def last_closed(now: datetime) -> date:
    today = now.date()
    done = (now.hour, now.minute) >= store.CLOSED_AT
    return (
        today if holidays.is_trading_day(today) and done else holidays.previous_trading_day(today)
    )


# ---------- contracts (scrip master, daily) ----------


class ContractsIn(BaseModel):
    # raw scrip master rows of the NFO index contracts (the script filters the 30 MB file)
    rows: list[dict[str, Any]] = Field(min_length=1, max_length=30000)


class ContractsOut(BaseModel):
    saved: int
    dropped: int


@router.post(
    "/api/cron/fno/contracts", response_model=ContractsOut, dependencies=[Depends(require_cron)]
)
def sync_contracts(body: ContractsIn, db: Db) -> ContractsOut:
    items = cx.from_master(body.rows, set(fno_config.BY_KEY))
    saved, dropped = store.replace_contracts(db, items, _now().date())
    log.info("fno_contracts_synced", extra={"saved": saved, "dropped": dropped})
    return ContractsOut(saved=saved, dropped=dropped)


# ---------- candles + OI (after the close, in batches) ----------


class SyncIn(BaseModel):
    budget_s: float = Field(default=45, ge=1, le=55)


class SyncOut(BaseModel):
    status: Literal["ok", "partial", "skipped"]
    reason: str | None = None
    done: bool = False
    synced: int = 0
    current: int = 0
    failed: list[str] = []


def owner_client(db: Db, angel: Angel) -> AngelClient | None:
    """The owner's Angel session (background data jobs never use the friend's)."""
    owner = config_or_503(config.owner_client_code)
    key = config_or_503(config.session_key)
    session = sessions.latest_for_client(db, owner)
    user = sessions.find_user(db, owner)
    api_key = api_keys.for_user(user, key) if user else None
    if session is None or api_key is None:
        return None
    client = angel(api_key, sessions.angel_jwt(session, key))
    client.throttle(BULK_THROTTLE)
    return client


@router.post("/api/cron/fno/sync", response_model=SyncOut, dependencies=[Depends(require_cron)])
def sync_data(body: SyncIn, db: Db, angel: Angel) -> SyncOut:
    """Record Nifty / VIX / futures / options candles; call again until `done`."""
    client = owner_client(db, angel)
    if client is None:
        return SyncOut(status="skipped", reason="no_owner_session")
    now = _now()
    res = jobs.run(db, client, now.date(), last_closed(now), time.monotonic() + body.budget_s)
    out = SyncOut(**res.__dict__)
    log.info("fno_sync", extra=out.model_dump())
    return out


# ---------- data health ----------


class SeriesOut(BaseModel):
    name: str
    interval: str
    first: date | None
    last: date | None
    candles: int
    kb: float
    stale: bool


class OptionsOut(BaseModel):
    contracts: int
    days: int
    first: date | None
    last: date | None
    kb: float
    stale: bool


class ChainOut(BaseModel):
    underlying: str
    count: int
    lot_size: int | None
    strike_step: Decimal | None
    futures: list[date]
    option_expiries: list[date]
    updated: date | None
    stale: bool


class HealthOut(BaseModel):
    last_session: date
    series: list[SeriesOut]
    options: OptionsOut
    contracts: list[ChainOut]
    total_kb: float


@router.get("/api/fno/data-health", response_model=HealthOut)
def data_health(_: Found, db: Db) -> HealthOut:
    now = _now()
    closed = last_closed(now)
    h = jobs.health(db, now.date(), closed)
    return HealthOut(
        last_session=closed,
        series=[SeriesOut(**s.__dict__) for s in h.series],
        options=OptionsOut(**h.options.__dict__),
        contracts=[ChainOut(**c.__dict__) for c in h.contracts],
        total_kb=h.total_kb,
    )
