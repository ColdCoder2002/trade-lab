"""F&O strategy report cards (from the GitHub backtest job) and the calls they made on a past
day (the simulator's Replay). Read-only; nothing is computed here."""

import json
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from backend.api.deps import Db, Found
from backend.core import config
from backend.core.errors import ApiError
from backend.db.models import FnoBacktest
from backend.fno.backtest import store
from backend.fno.backtest.report import TRAIN_END, Summary, checks, tier
from backend.fno.calls import service as live_calls
from backend.fno.strategies import ALL, BY_KEY, GROUP

router = APIRouter()


class SummaryOut(BaseModel):
    trades: int
    wins: int
    win_rate: Decimal
    avg_r: Decimal
    profit_factor: Decimal | None
    pnl: Decimal
    charges: Decimal
    max_dd_r: Decimal


class CheckOut(BaseModel):
    label: str
    ok: bool
    value: str
    need: str


CURVE_POINTS = 80


def _curve(trades: list[dict[str, Any]]) -> tuple[list[float], int | None]:
    """Running R total after each trade, thinned to about 80 points, and the point where the
    test years start (None: no test trade)."""
    run, pts, split = 0.0, [0.0], None
    end = TRAIN_END.isoformat()
    for i, t in enumerate(trades):
        run += float(t["r"])
        pts.append(round(run, 2))
        if split is None and t["day"] > end:
            split = i
    step = max(1, len(pts) // CURVE_POINTS)
    keep = pts[::step]
    if keep[-1] != pts[-1]:
        keep.append(pts[-1])
    return keep, None if split is None else split // step


class TrendPartOut(BaseModel):
    train: SummaryOut
    test: SummaryOut
    passed: bool
    reasons: list[str]


class CardOut(BaseModel):
    key: str
    name: str
    idea: str
    status: Literal["ok", "outdated", "not_run"]  # outdated: the rule changed since the run
    alerts: bool  # False = watch only: shown here and in Replay, never sent live
    tier: str = "untested"  # live | pass | near | few | fail | untested (leaderboard)
    group: str = ""  # Breakouts | Trend | Reversal | Patterns
    ran_at: datetime | None = None
    days: int = 0
    first_day: date | None = None
    last_day: date | None = None
    passed: bool = False
    reasons: list[str] = []
    train: SummaryOut | None = None
    test: SummaryOut | None = None
    skipped: dict[str, int] = {}
    checks: list[CheckOut] = []
    curve: list[float] = []  # running R total (thinned)
    split: int | None = None  # curve index where the test years start
    by_trend: dict[str, TrendPartOut] = {}  # with / against the day's trend, range, forming


class CardsOut(BaseModel):
    items: list[CardOut]
    owner: bool = False  # the owner may switch live calls on


class TradeOut(BaseModel):
    day: date
    side: Literal["CE", "PE"]
    strike: int
    reason: str
    stop: Decimal
    target: Decimal
    entry_ts: int
    entry: Decimal
    exit_ts: int
    exit: Decimal
    exit_kind: Literal["STOP", "TARGET", "CLOSE"]
    lots: int
    qty: int
    risk: Decimal
    charges: Decimal
    pnl: Decimal
    r: Decimal
    expiry_day: bool
    source: str
    day_type: str = ""


class TradesOut(BaseModel):
    key: str
    trades: list[TradeOut]


class CallOut(TradeOut):
    strategy: str
    name: str


class CallsOut(BaseModel):
    day: date
    calls: list[CallOut]


_TRADES: dict[str, tuple[datetime, list[dict[str, Any]]]] = {}


def _trades(row: FnoBacktest) -> list[dict[str, Any]]:
    """Decompressed once per run (the job rewrites the row, which changes ran_at)."""
    hit = _TRADES.get(row.strategy)
    if hit is None or hit[0] != row.ran_at:
        hit = (row.ran_at, store.trades_of(row))
        _TRADES[row.strategy] = hit
    return hit[1]


def _summary(s: SummaryOut) -> Summary:
    return Summary(**s.model_dump())


def _rows(db: Session) -> dict[str, FnoBacktest]:
    return {r.strategy: r for r in store.rows(db)}


@router.get("/api/fno/strategies", response_model=CardsOut)
def cards(found: Found, db: Db) -> CardsOut:
    """`alerts`: the owner's live-call switch for each strategy (off unless switched on)."""
    rows = _rows(db)
    switches = live_calls.alert_switches(db)
    out: list[CardOut] = []
    for s in ALL:
        row = rows.get(s.key)
        if row is None:
            out.append(
                CardOut(
                    key=s.key,
                    name=s.name,
                    idea=s.idea,
                    status="not_run",
                    alerts=switches.get(s.key, False),
                    tier=tier(None, switches.get(s.key, False)),
                    group=GROUP.get(s.key, ""),
                )
            )
            continue
        c = json.loads(row.card)
        ok = row.version == store.version(s)
        train, test = SummaryOut(**c["train"]), SummaryOut(**c["test"])
        curve, split = _curve(_trades(row))
        out.append(
            CardOut(
                key=s.key,
                name=s.name,
                idea=s.idea,
                alerts=switches.get(s.key, False),
                status="ok" if ok else "outdated",
                tier=tier(c if ok else None, switches.get(s.key, False)),
                group=GROUP.get(s.key, ""),
                ran_at=row.ran_at,
                days=row.days,
                first_day=row.first_day,
                last_day=row.last_day,
                passed=c["passed"],
                reasons=c["reasons"],
                train=train,
                test=test,
                skipped=json.loads(row.skipped),
                checks=[
                    CheckOut(label=k.label, ok=k.ok, value=k.value, need=k.need)
                    for k in checks(_summary(train), _summary(test))
                ],
                curve=curve,
                split=split,
                by_trend={k: TrendPartOut(**v) for k, v in c.get("by_trend", {}).items()},
            )
        )
    return CardsOut(items=out, owner=found[0].client_code == config.owner_client_code())


@router.get("/api/fno/strategies/{strategy}/trades", response_model=TradesOut)
def trades(strategy: str, found: Found, db: Db) -> TradesOut:
    if strategy not in BY_KEY:
        raise ApiError(404, "strategy_unknown", "No such strategy.")
    row = db.get(FnoBacktest, strategy)
    items = _trades(row) if row is not None else []
    return TradesOut(key=strategy, trades=[TradeOut(**t) for t in items])


@router.get("/api/fno/sim/calls", response_model=CallsOut)
def calls(found: Found, db: Db, date_: Annotated[date, Query(alias="date")]) -> CallsOut:
    """Every strategy's trades on that past day, as the backtest made them (Replay)."""
    day = date_.isoformat()
    out: list[CallOut] = []
    for key, row in _rows(db).items():
        s = BY_KEY.get(key)
        if s is None:
            continue
        for t in _trades(row):
            if t["day"] == day:
                out.append(CallOut(strategy=key, name=s.name, **t))
    out.sort(key=lambda c: c.entry_ts)
    return CallsOut(day=date_, calls=out)
