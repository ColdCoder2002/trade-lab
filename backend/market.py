"""Market data API: daily candles and live quote."""

import logging
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from typing import Annotated
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.orm import Session

from backend import candles, config, sessions
from backend.angel import AngelClient, AngelError, RateLimitedError, RejectedError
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

router = APIRouter(prefix="/api")


def instrument(symbol: str) -> Instrument:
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


@router.get("/candles", response_model=CandlesOut)
def get_candles(
    symbol: str,
    _: Annotated[User, Depends(require_user)],
    db: Annotated[Session, Depends(get_db)],
) -> CandlesOut:
    inst = instrument(symbol)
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


class QuoteOut(BaseModel):
    symbol: str
    ltp: str
    open: str
    high: str
    low: str
    prev_close: str
    change: str
    change_pct: str
    time_ist: str


def _dec(value: object) -> Decimal:
    try:
        return Decimal(str(value))
    except InvalidOperation as exc:
        raise AngelError("bad number in quote") from exc


@router.get("/quote", response_model=QuoteOut)
def get_quote(
    symbol: str,
    found: Annotated[tuple[User, AuthSession], Depends(require_session)],
    angel: Annotated[AngelFactory, Depends(get_angel_factory)],
) -> QuoteOut:
    inst = instrument(symbol)
    user, session = found
    client = _client(angel, session)
    try:
        q = client.quote_ohlc(inst.exchange, inst.symbol_token)
        ltp, prev = _dec(q.get("ltp")), _dec(q.get("close"))
        o, h, low = _dec(q.get("open")), _dec(q.get("high")), _dec(q.get("low"))
    except RateLimitedError as exc:
        raise ApiError(
            429, "angel_busy", "Angel is busy (too many requests). Try again in a minute."
        ) from exc
    except RejectedError as exc:
        raise _expired(user, exc) from exc
    except AngelError as exc:
        log.error("quote_failed", extra={"user_id": user.id, "error": str(exc)})
        raise ApiError(502, "angel_unavailable", "Angel is not responding. Try again.") from exc
    change = ltp - prev
    pct = (change / prev * 100).quantize(Decimal("0.01")) if prev else Decimal("0")
    return QuoteOut(
        symbol=inst.symbol,
        ltp=str(ltp),
        open=str(o),
        high=str(h),
        low=str(low),
        prev_close=str(prev),
        change=str(change),
        change_pct=str(pct),
        time_ist=datetime.now(IST).isoformat(timespec="seconds"),
    )


def _client(angel: AngelFactory, session: AuthSession) -> AngelClient:
    api_key = config_or_503(config.angel_api_key)
    key = config_or_503(config.session_key)
    return angel(api_key, sessions.angel_jwt(session, key))


def _expired(user: User, exc: Exception) -> ApiError:
    log.warning("angel_rejected", extra={"user_id": user.id, "angel_code": str(exc)})
    return ApiError(401, "angel_session_expired", "Angel session expired. Please log in again.")


class SyncIn(BaseModel):
    symbol: str


class SyncOut(BaseModel):
    symbol: str
    fetched: int
    first: date | None
    last: date | None


@router.post("/candles/sync", response_model=SyncOut)
def sync_candles(
    body: SyncIn,
    found: Annotated[tuple[User, AuthSession], Depends(require_session)],
    db: Annotated[Session, Depends(get_db)],
    angel: Annotated[AngelFactory, Depends(get_angel_factory)],
) -> SyncOut:
    inst = instrument(body.symbol)
    user, session = found
    client = _client(angel, session)
    try:
        result = candles.sync(db, client, inst, datetime.now(IST).date())
    except RateLimitedError as exc:
        raise ApiError(
            429, "angel_busy", "Angel is busy (too many requests). Try again in a minute."
        ) from exc
    except RejectedError as exc:
        raise _expired(user, exc) from exc
    except AngelError as exc:
        log.error("candles_failed", extra={"user_id": user.id, "error": str(exc)})
        raise ApiError(502, "angel_unavailable", "Angel is not responding. Try again.") from exc
    log.info(
        "candles_synced", extra={"user_id": user.id, "symbol": inst.symbol, "n": result.fetched}
    )
    return SyncOut(symbol=inst.symbol, fetched=result.fetched, first=result.first, last=result.last)
