"""Signal Journal: nightly recording (cron secret), the journal, own picks and the change log."""

import json
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from backend.analytics.strategy import library
from backend.api.deps import Db, Found, instrument
from backend.api.routes.cron import require_cron
from backend.core.errors import ApiError
from backend.db.models import JournalChange, JournalEntry
from backend.db.session import get_db
from backend.services import board, journal

router = APIRouter()


class RecordOut(BaseModel):
    day: date | None
    added: int
    filled: int


@router.post("/api/cron/journal", response_model=RecordOut, dependencies=[Depends(require_cron)])
def record(db: Annotated[Session, Depends(get_db)]) -> RecordOut:
    """Nightly, after the board: copy its top rows, then fill results of open rows."""
    day = board.latest_day(db)
    added = journal.record_board(db, day) if day else 0
    return RecordOut(day=day, added=added, filled=journal.fill(db))


class EntryOut(BaseModel):
    id: int
    source: Literal["system", "manual"]
    side: Literal["bull", "bear"]
    day: date
    symbol: str
    score: int | None
    strategies: list[str]
    strategy_names: list[str]
    reason: str
    mood: str
    cap: str
    bench: str
    sector: str
    sector_mood: str
    score_version: int | None
    rule_version: int
    signal_close: str
    sl_pct: str
    target_pct: str | None
    atr_pct: str | None
    trail_pct: str
    entry_day: date | None
    entry_price: str | None
    r5: int | None
    r10: int | None
    r20: int | None
    n5: int | None
    n10: int | None
    n20: int | None
    max_up: int | None
    max_down: int | None
    exit_day: date | None
    exit_price: str | None
    exit_ret: int | None
    exit_reason: str | None
    held: int | None
    status: str


def _rs(paise: int | None) -> str | None:
    return None if paise is None else f"{paise / 100:.2f}"


def _out(e: JournalEntry, names: dict[str, str]) -> EntryOut:
    ids = json.loads(e.strategies)
    return EntryOut(
        id=e.id,
        source=e.source,  # type: ignore[arg-type]
        side=e.side,  # type: ignore[arg-type]
        day=e.day,
        symbol=e.symbol,
        score=e.score,
        strategies=ids,
        strategy_names=[names.get(i, i) for i in ids],
        reason=e.reason,
        mood=e.mood,
        cap=e.cap,
        bench=e.bench,
        sector=e.sector,
        sector_mood=e.sector_mood,
        score_version=e.score_version,
        rule_version=e.rule_version,
        signal_close=_rs(e.signal_close) or "0",
        sl_pct=str(e.sl_pct),
        target_pct=None if e.target_pct is None else str(e.target_pct),
        atr_pct=None if e.atr_pct is None else str(e.atr_pct),
        trail_pct=str(e.trail_pct),
        entry_day=e.entry_day,
        entry_price=_rs(e.entry_price),
        r5=e.r5,
        r10=e.r10,
        r20=e.r20,
        n5=e.n5,
        n10=e.n10,
        n20=e.n20,
        max_up=e.max_up,
        max_down=e.max_down,
        exit_day=e.exit_day,
        exit_price=_rs(e.exit_price),
        exit_ret=e.exit_ret,
        exit_reason=e.exit_reason,
        held=e.held,
        status=e.status,
    )


def _names() -> dict[str, str]:
    return {s.id: s.name for s in library.defaults()}


@router.get("/api/journal", response_model=list[EntryOut])
def get_journal(found: Found, db: Db) -> list[EntryOut]:
    names = _names()
    return [_out(e, names) for e in journal.visible(db, found[0].id)]


class PickIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    symbol: Annotated[str, Field(min_length=1, max_length=40)]
    side: Literal["bull", "bear"] = "bull"
    sl_pct: Annotated[Decimal | None, Field(ge=Decimal("0.5"), le=50)] = None  # None: ATR stop
    target_pct: Annotated[Decimal | None, Field(ge=Decimal("0.5"), le=500)] = None  # None: trail
    reason: Annotated[str, Field(min_length=3, max_length=1000)]


@router.post("/api/journal", response_model=EntryOut, status_code=201)
def add_pick(body: PickIn, found: Found, db: Db) -> EntryOut:
    inst = instrument(db, body.symbol)
    if inst.kind != "EQ":
        raise ApiError(422, "invalid_input", "Pick a stock, not an index.")
    try:
        e = journal.add_manual(
            db, found[0].id, inst, body.side, body.sl_pct, body.target_pct, body.reason
        )
    except ValueError as exc:
        raise ApiError(409, "conflict", str(exc)) from exc
    return _out(e, _names())


class ChangeIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: Annotated[str, Field(min_length=3, max_length=120)]
    before: Annotated[str, Field(max_length=4000)] = ""
    after: Annotated[str, Field(max_length=4000)] = ""
    note: Annotated[str, Field(max_length=4000)] = ""


class ChangeOut(BaseModel):
    id: int
    title: str
    before: str
    after: str
    note: str
    created_at: datetime


def _change(c: JournalChange) -> ChangeOut:
    return ChangeOut(
        id=c.id, title=c.title, before=c.before, after=c.after, note=c.note, created_at=c.created_at
    )


@router.get("/api/journal/changes", response_model=list[ChangeOut])
def list_changes(found: Found, db: Db) -> list[ChangeOut]:
    return [_change(c) for c in journal.changes(db, found[0].id)]


@router.post("/api/journal/changes", response_model=ChangeOut, status_code=201)
def add_change(body: ChangeIn, found: Found, db: Db) -> ChangeOut:
    c = JournalChange(
        user_id=found[0].id,
        title=body.title.strip(),
        before=body.before,
        after=body.after,
        note=body.note,
    )
    db.add(c)
    db.commit()
    return _change(c)
