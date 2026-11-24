"""Saved and recent backtest runs, and the user's own broker charges."""

import json
from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, Response
from pydantic import BaseModel, ConfigDict, Field

from backend.api.deps import Db, Found
from backend.api.routes.backtests import BacktestOut
from backend.core.errors import ApiError
from backend.db.models import BacktestRun
from backend.reference.brokers import BrokerProfile
from backend.services import broker_profiles, runs

router = APIRouter(prefix="/api/backtests")


class RunOut(BaseModel):
    id: int
    symbol: str
    strategy_id: str
    strategy_name: str
    timeframe: str
    period: str
    saved: bool
    name: str
    notes: str
    tags: list[str]
    summary: dict[str, Any]
    created_at: datetime
    used_at: datetime
    expires_at: datetime | None


class RunDetailOut(RunOut):
    request: dict[str, Any]
    result: BacktestOut


class RunPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")

    saved: bool | None = None
    name: Annotated[str | None, Field(max_length=80)] = None
    notes: Annotated[str | None, Field(max_length=2000)] = None
    tags: Annotated[list[Annotated[str, Field(max_length=40)]] | None, Field(max_length=20)] = None


def _out(r: BacktestRun) -> RunOut:
    return RunOut(
        id=r.id,
        symbol=r.symbol,
        strategy_id=r.strategy_id,
        strategy_name=r.strategy_name,
        timeframe=r.timeframe,
        period=r.period,
        saved=r.saved,
        name=r.name,
        notes=r.notes,
        tags=[t for t in r.tags.split(",") if t],
        summary=json.loads(r.summary),
        created_at=r.created_at,
        used_at=r.used_at,
        expires_at=r.expires_at,
    )


def _mine(db: Db, user_id: int, run_id: int) -> BacktestRun:
    row = runs.get(db, user_id, run_id)
    if row is None:
        raise ApiError(404, "not_found", "Run not found.")
    return row


@router.get("/runs", response_model=list[RunOut])
def list_runs(found: Found, db: Db, saved: bool = True) -> list[RunOut]:
    return [_out(r) for r in runs.listing(db, found[0].id, saved)]


@router.get("/runs/{run_id}", response_model=RunDetailOut)
def get_run(run_id: int, found: Found, db: Db) -> RunDetailOut:
    row = _mine(db, found[0].id, run_id)
    result = BacktestOut.model_validate_json(runs.unpack(row.result))
    return RunDetailOut(
        **_out(row).model_dump(),
        request=json.loads(row.request),
        result=result.model_copy(update={"run_id": row.id, "saved": row.saved, "cached": True}),
    )


@router.patch("/runs/{run_id}", response_model=RunOut)
def patch_run(run_id: int, body: RunPatch, found: Found, db: Db) -> RunOut:
    row = _mine(db, found[0].id, run_id)
    try:
        runs.update(db, row, saved=body.saved, name=body.name, notes=body.notes, tags=body.tags)
    except runs.SavedLimitError as exc:
        raise ApiError(409, "limit_reached", str(exc)) from exc
    db.commit()
    return _out(row)


@router.delete("/runs/{run_id}", status_code=204)
def delete_run(run_id: int, found: Found, db: Db) -> Response:
    db.delete(_mine(db, found[0].id, run_id))
    db.commit()
    return Response(status_code=204)


@router.get("/broker-profile", response_model=BrokerProfile | None)
def get_broker(found: Found, db: Db) -> BrokerProfile | None:
    return broker_profiles.get(db, found[0].id)


@router.put("/broker-profile", response_model=BrokerProfile)
def put_broker(body: BrokerProfile, found: Found, db: Db) -> BrokerProfile:
    out = broker_profiles.put(db, found[0].id, body)
    db.commit()
    return out


@router.delete("/broker-profile", status_code=204)
def delete_broker(found: Found, db: Db) -> Response:
    broker_profiles.remove(db, found[0].id)
    db.commit()
    return Response(status_code=204)
