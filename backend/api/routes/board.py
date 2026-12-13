"""Signal Board: nightly / weekly jobs (cron secret) and the board for logged-in users."""

import json
import logging
from collections import defaultdict
from datetime import date, datetime
from typing import Annotated, Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.analytics.patterns.library import BY_ID as PATTERN_IDS
from backend.analytics.strategy import library
from backend.api.deps import Db, Found
from backend.api.routes.cron import require_cron
from backend.core.errors import ApiError
from backend.db.models import (
    BoardDay,
    IndexMember,
    Instrument,
    JournalEntry,
    PatternHit,
    StrategyProven,
)
from backend.db.session import get_db
from backend.services import (
    alerts,
    board,
    delivery,
    pattern_alerts,
    pattern_edges,
    pattern_journal,
    pattern_scan,
)

router = APIRouter()
log = logging.getLogger("trade_lab.cron")
IST = ZoneInfo("Asia/Kolkata")


class JobIn(BaseModel):
    cursor: str | None = Field(default=None, pattern=r"^\d{1,16}$")
    budget_s: Annotated[float, Field(gt=0, le=50)] = 40


class JobOut(BaseModel):
    processed: int
    next_cursor: str | None
    done: bool
    remaining: int
    day: date | None = None


@router.post("/api/cron/board-batch", response_model=JobOut, dependencies=[Depends(require_cron)])
def board_batch(body: JobIn, db: Annotated[Session, Depends(get_db)]) -> JobOut:
    """Nightly: fresh signals and scores for the next batch of stocks (resume with next_cursor)."""
    today = datetime.now(IST).date()
    res, day = board.board_batch(db, body.cursor, body.budget_s, today)
    if res.done:
        board.purge(db, today)
    return JobOut(**vars(res), day=day)


@router.post("/api/cron/proven-batch", response_model=JobOut, dependencies=[Depends(require_cron)])
def proven_batch(body: JobIn, db: Annotated[Session, Depends(get_db)]) -> JobOut:
    """Weekly: every strategy's record on every stock over its stored history."""
    res = board.proven_batch(db, body.cursor, body.budget_s, datetime.now(IST).date())
    return JobOut(**vars(res))


@router.post("/api/cron/pattern-edges", response_model=JobOut, dependencies=[Depends(require_cron)])
def pattern_edges_batch(body: JobIn, db: Annotated[Session, Depends(get_db)]) -> JobOut:
    """Weekly: which bullish patterns made money on every stock (resume with next_cursor)."""
    return JobOut(**vars(pattern_edges.edges_batch(db, body.cursor, body.budget_s)))


class PatternJournalOut(JobOut):
    new_signals: int
    changes: int


@router.post(
    "/api/cron/pattern-journal",
    response_model=PatternJournalOut,
    dependencies=[Depends(require_cron)],
)
def pattern_journal_run(body: JobIn, db: Annotated[Session, Depends(get_db)]) -> PatternJournalOut:
    """Nightly after the scan: new top-pattern signals, then their 4 paper trades updated
    (resume with next_cursor). The first call warns the owner when the stocks' pattern
    records are missing or old, because then no top pattern and no alert can come."""
    if not body.cursor and (why := pattern_edges.health(db)) is not None:
        log.warning("pattern_edges_unhealthy", extra={"why": why})
        alerts.notify_owner(
            db,
            "system",
            f"⚠️ <b>No pattern alerts</b>\nTonight {why}. Run the Pattern edges workflow on GitHub.",
        )
    res = pattern_journal.run(db, int(body.cursor) if body.cursor else None, body.budget_s)
    return PatternJournalOut(
        processed=res.processed,
        next_cursor=None if res.last_id is None else str(res.last_id),
        done=res.done,
        remaining=res.remaining,
        new_signals=len(res.new_signals),
        changes=len(res.changes),
    )


@router.post(
    "/api/cron/pattern-recheck", response_model=JobOut, dependencies=[Depends(require_cron)]
)
def pattern_recheck(body: JobIn, db: Annotated[Session, Depends(get_db)]) -> JobOut:
    """After the delivery file: the newest scan day's delivery checks, measured again where
    they had no data yet (resume with next_cursor)."""
    day = pattern_scan.latest_day(db)
    got = delivery.latest_day(db)
    if day is None or got is None or got < day:
        return JobOut(processed=0, next_cursor=None, done=True, remaining=0, day=day)
    n, last, done, left = pattern_scan.remeasure(db, day, body.cursor, body.budget_s)
    return JobOut(
        processed=n, next_cursor=None if done else last, done=done, remaining=left, day=day
    )


class PatternAlertsOut(BaseModel):
    sent: int
    edited: int
    replies: int
    summaries: int


@router.post(
    "/api/cron/pattern-alerts",
    response_model=PatternAlertsOut,
    dependencies=[Depends(require_cron)],
)
def pattern_alerts_run(db: Annotated[Session, Depends(get_db)]) -> PatternAlertsOut:
    """After the Pattern Journal: Telegram alerts for new top-pattern signals, status edits and
    replies on the old ones, and the evening summary (nothing is sent twice)."""
    names = dict(db.execute(select(Instrument.symbol, Instrument.name)).tuples().all())
    res = pattern_alerts.run(db, datetime.now(IST).date(), names)
    return PatternAlertsOut(**vars(res))


class WeeklyOut(BaseModel):
    sent: int


@router.post(
    "/api/cron/pattern-weekly", response_model=WeeklyOut, dependencies=[Depends(require_cron)]
)
def pattern_weekly(db: Annotated[Session, Depends(get_db)]) -> WeeklyOut:
    """Sunday morning: the Pattern Journal's week just ended, on Telegram."""
    names = dict(db.execute(select(Instrument.symbol, Instrument.name)).tuples().all())
    return WeeklyOut(sent=pattern_alerts.weekly(db, datetime.now(IST).date(), names))


class ProvenOut(BaseModel):
    trades: int
    win_rate_pct: float
    profit_factor: float | None
    return_pct: float
    buy_hold_pct: float | None


class HitOut(BaseModel):
    strategy_id: str
    name: str
    family: str
    age: int
    proven: ProvenOut | None


class BoardRowOut(BaseModel):
    symbol: str
    name: str
    industry: str
    indices: list[str]
    score: int
    families: list[str]
    close: str
    change_pct: str
    hits: list[HitOut]
    journal_id: int | None = None  # the system journal row for this signal (paper buys link to it)
    sl_pct: str | None = None  # its ATR stop-loss %, used to prefill a paper buy
    patterns: list[str] = []  # candlestick patterns found that day ("Hammer (triggered)")


class BoardOut(BaseModel):
    day: date | None
    days: list[date]
    side: Literal["bull", "bear"]
    score_version: int | None
    stocks: int
    rows: list[BoardRowOut]


@router.get("/api/board", response_model=BoardOut)
def get_board(
    _: Found, db: Db, side: Literal["bull", "bear"] = "bull", day: date | None = None
) -> BoardOut:
    all_days = board.days(db)
    pick = day or (all_days[0] if all_days else None)
    if pick is None:
        return BoardOut(day=None, days=[], side=side, score_version=None, stocks=0, rows=[])
    meta = db.get(BoardDay, pick)
    if meta is None or not meta.done:
        raise ApiError(404, "not_found", "No board for that day.")
    found = board.rows(db, pick, side)
    tokens = [r.token for r, _ in found]
    proven = {
        t: json.loads(d)
        for t, d in db.execute(
            select(StrategyProven.token, StrategyProven.data).where(
                StrategyProven.token.in_(tokens)
            )
        )
    }
    member: dict[str, list[str]] = defaultdict(list)
    for idx, tok in db.execute(
        select(IndexMember.index_symbol, IndexMember.token).where(IndexMember.token.in_(tokens))
    ):
        member[tok].append(idx)
    names = {s.id: s for s in library.defaults()}
    journal = {
        e.token: e
        for e in db.scalars(
            select(JournalEntry).where(
                JournalEntry.source == "system",
                JournalEntry.day == pick,
                JournalEntry.side == side,
                JournalEntry.token.in_(tokens),
            )
        )
    }
    candle_hits: dict[str, list[str]] = defaultdict(list)
    for h in db.scalars(
        select(PatternHit).where(PatternHit.day == pick, PatternHit.token.in_(tokens))
    ):
        p = PATTERN_IDS.get(h.pattern)
        if p is not None and (p.side == "neutral" or (p.side == "bull") == (side == "bull")):
            candle_hits[h.token].append(f"{p.name} ({h.state})")
    out = []
    for r, inst in found:
        p = proven.get(r.token, {})
        hits = []
        for sid, age in json.loads(r.hits):
            s = names.get(sid)
            rec = p.get(sid)
            hits.append(
                HitOut(
                    strategy_id=sid,
                    name=s.name if s else sid,
                    family=s.category if s else "",
                    age=age,
                    proven=None
                    if rec is None
                    else ProvenOut(
                        trades=rec[0],
                        win_rate_pct=rec[1],
                        profit_factor=rec[2],
                        return_pct=rec[3],
                        buy_hold_pct=rec[4],
                    ),
                )
            )
        out.append(
            BoardRowOut(
                symbol=inst.symbol,
                name=inst.name,
                industry=inst.industry,
                indices=sorted(member.get(r.token, [])),
                score=r.score,
                families=[f for f in r.families.split(",") if f],
                close=f"{r.close / 100:.2f}",
                change_pct=f"{r.change_bp / 100:.2f}",
                hits=hits,
                journal_id=journal[r.token].id if r.token in journal else None,
                sl_pct=str(journal[r.token].sl_pct) if r.token in journal else None,
                patterns=candle_hits.get(r.token, []),
            )
        )
    return BoardOut(
        day=pick,
        days=all_days,
        side=side,
        score_version=meta.score_version,
        stocks=meta.stocks,
        rows=out,
    )
