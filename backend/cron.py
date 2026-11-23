"""Scheduled jobs, called by GitHub Actions with a secret header."""

import hmac
import logging
from datetime import date, datetime
from typing import Annotated, Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Header
from pydantic import BaseModel
from sqlalchemy.orm import Session

from backend import candles, config, sessions
from backend.angel import AngelError, RejectedError
from backend.auth import AngelFactory, config_or_503, get_angel_factory
from backend.db import get_db
from backend.errors import ApiError
from backend.instruments import BY_SYMBOL

log = logging.getLogger("trade_lab.cron")
IST = ZoneInfo("Asia/Kolkata")

router = APIRouter(prefix="/api/cron")


def require_cron(authorization: Annotated[str | None, Header()] = None) -> None:
    secret = config_or_503(config.cron_secret)
    given = (authorization or "").removeprefix("Bearer ").strip()
    if not hmac.compare_digest(given.encode(), secret.encode()):
        raise ApiError(401, "unauthorized", "Unauthorized.")


class SymbolResult(BaseModel):
    symbol: str
    fetched: int
    last: date | None


class CronOut(BaseModel):
    status: Literal["ok", "skipped"]
    reason: str | None = None
    results: list[SymbolResult] = []


@router.post("/update-candles", response_model=CronOut, dependencies=[Depends(require_cron)])
def update_candles(
    db: Annotated[Session, Depends(get_db)],
    angel: Annotated[AngelFactory, Depends(get_angel_factory)],
) -> CronOut:
    owner = config_or_503(config.owner_client_code)
    session = sessions.latest_for_client(db, owner)
    if session is None:
        log.info("cron_skipped", extra={"reason": "no_owner_session"})
        return CronOut(status="skipped", reason="no_owner_session")

    api_key = config_or_503(config.angel_api_key)
    key = config_or_503(config.session_key)
    client = angel(api_key, sessions.angel_jwt(session, key))
    today = datetime.now(IST).date()
    results = []
    try:
        for inst in BY_SYMBOL.values():
            r = candles.sync(db, client, inst, today)
            results.append(SymbolResult(symbol=inst.symbol, fetched=r.fetched, last=r.last))
    except RejectedError:
        log.info("cron_skipped", extra={"reason": "angel_session_expired"})
        return CronOut(status="skipped", reason="angel_session_expired")
    except AngelError as exc:
        log.error("cron_failed", extra={"error": str(exc)})
        raise ApiError(502, "angel_unavailable", "Angel is not responding.") from exc
    log.info("cron_ok", extra={"results": [r.model_dump(mode="json") for r in results]})
    return CronOut(status="ok", results=results)
