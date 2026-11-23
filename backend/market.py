"""Market data API: daily candles."""

import logging
from datetime import date, datetime
from typing import Annotated
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.orm import Session

from backend import candles, config, sessions
from backend.angel import AngelError, RejectedError
from backend.auth import (
    AngelFactory,
    config_or_503,
    get_angel_factory,
    require_session,
    require_user,
)
from backend.db import get_db
from backend.errors import ApiError
from backend.instruments import BY_SYMBOL, Instrument
from backend.models import AuthSession, User

log = logging.getLogger("trade_lab.market")
IST = ZoneInfo("Asia/Kolkata")

router = APIRouter(prefix="/api/candles")


def _instrument(symbol: str) -> Instrument:
    inst = BY_SYMBOL.get(symbol.upper())
    if inst is None:
        raise ApiError(404, "unknown_symbol", f"Unknown symbol: {symbol[:20]}")
    return inst


class CandleOut(BaseModel):
    time: date
    open: str
    high: str
    low: str
    close: str
    volume: int


class CandlesOut(BaseModel):
    symbol: str
    name: str
    candles: list[CandleOut]


@router.get("", response_model=CandlesOut)
def get_candles(
    symbol: str,
    _: Annotated[User, Depends(require_user)],
    db: Annotated[Session, Depends(get_db)],
) -> CandlesOut:
    inst = _instrument(symbol)
    rows = candles.read(db, inst)
    return CandlesOut(
        symbol=inst.symbol,
        name=inst.name,
        candles=[
            CandleOut(
                time=r.day,
                open=str(r.open),
                high=str(r.high),
                low=str(r.low),
                close=str(r.close),
                volume=r.volume,
            )
            for r in rows
        ],
    )


class SyncIn(BaseModel):
    symbol: str


class SyncOut(BaseModel):
    symbol: str
    fetched: int
    first: date | None
    last: date | None


@router.post("/sync", response_model=SyncOut)
def sync_candles(
    body: SyncIn,
    found: Annotated[tuple[User, AuthSession], Depends(require_session)],
    db: Annotated[Session, Depends(get_db)],
    angel: Annotated[AngelFactory, Depends(get_angel_factory)],
) -> SyncOut:
    inst = _instrument(body.symbol)
    user, session = found
    api_key = config_or_503(config.angel_api_key)
    key = config_or_503(config.session_key)
    client = angel(api_key, sessions.angel_jwt(session, key))
    try:
        result = candles.sync(db, client, inst, datetime.now(IST).date())
    except RejectedError as exc:
        log.warning("candles_rejected", extra={"user_id": user.id, "angel_code": str(exc)})
        raise ApiError(
            401, "angel_session_expired", "Angel session expired. Please log in again."
        ) from exc
    except AngelError as exc:
        log.error("candles_failed", extra={"user_id": user.id, "error": str(exc)})
        raise ApiError(502, "angel_unavailable", "Angel is not responding. Try again.") from exc
    log.info(
        "candles_synced", extra={"user_id": user.id, "symbol": inst.symbol, "n": result.fetched}
    )
    return SyncOut(symbol=inst.symbol, fetched=result.fetched, first=result.first, last=result.last)
