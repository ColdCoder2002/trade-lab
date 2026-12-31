"""F&O strategy report cards (from the GitHub backtest job) and the calls they made on a past
day (the simulator's Replay). Read-only; nothing is computed here."""

from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal

from fastapi import APIRouter, Query
from pydantic import BaseModel

from backend.api.deps import Db, Found
from backend.core import config
from backend.core.errors import ApiError
from backend.fno.backtest import store
from backend.fno.backtest.report import TRAIN_CHECK, Summary, checks, tier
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


class DayTypeOut(BaseModel):
    trades: int
    wins: int
    pnl: Decimal


class YearOut(BaseModel):
    """One test year in rupees after charges."""

    trades: int
    wins: int
    pnl: Decimal
    avg_win: Decimal
    avg_loss: Decimal
    avg_used: Decimal
    worst_fall: Decimal
    by_trend: dict[str, DayTypeOut]  # with / against the day's trend, range, forming


class CardOut(BaseModel):
    key: str
    name: str
    idea: str
    status: Literal["ok", "outdated", "not_run"]  # outdated: the rule changed since the run
    alerts: bool  # False = watch only: shown here and in Replay, never sent live
    tier: str = "untested"  # live | pass | near | few | fail | untested (leaderboard)
    group: str = ""  # Breakouts | Trend | Reversal | Patterns | Straddle
    pair: bool = False  # straddle / strangle: tested only on recorded option prices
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
    years: dict[str, YearOut] = {}  # test years with a trade: "2025", "2026", ...
    testing: bool = True  # the user's switch: signals listed on their Calls page
    auto: bool = False  # the user's switch: bought in their paper wallet


class CardsOut(BaseModel):
    items: list[CardOut]
    owner: bool = False  # the owner may switch live calls on


class TradeOut(BaseModel):
    day: date
    side: Literal["CE", "PE"]
    strike: int
    strike2: int = 0  # a pair's put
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


def _summary(s: SummaryOut) -> Summary:
    return Summary(**s.model_dump())


@router.get("/api/fno/strategies", response_model=CardsOut)
def cards(found: Found, db: Db) -> CardsOut:
    """`alerts`: the owner's live-call switch for each strategy (off unless switched on);
    `testing` and `auto` are the user's own."""
    user, _ = found
    rows = store.card_rows(db)  # never the trades
    off = live_calls.testing_off(db, user.id)
    auto = live_calls.auto_on(db, user.id)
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
                    pair=s.pair is not None,
                    testing=s.key not in off,
                    auto=s.key in auto,
                )
            )
            continue
        c = row.card
        ok = row.version == store.version(s)
        train, test = SummaryOut(**c["train"]), SummaryOut(**c["test"])
        out.append(
            CardOut(
                key=s.key,
                name=s.name,
                idea=s.idea,
                alerts=switches.get(s.key, False),
                status="ok" if ok else "outdated",
                tier=tier(c if ok else None, switches.get(s.key, False)),
                group=GROUP.get(s.key, ""),
                pair=s.pair is not None,
                ran_at=row.ran_at,
                days=row.days,
                first_day=row.first_day,
                last_day=row.last_day,
                passed=c["passed"],
                reasons=c["reasons"],
                train=train,
                test=test,
                skipped=row.skipped,
                checks=[
                    CheckOut(label=k.label, ok=k.ok, value=k.value, need=k.need)
                    for k in checks(_summary(train), _summary(test))
                    if s.pair is None or k.label != TRAIN_CHECK  # no real prices then
                ],
                years={y: YearOut(**v) for y, v in c.get("years", {}).items()},
                testing=s.key not in off,
                auto=s.key in auto,
            )
        )
    return CardsOut(items=out, owner=user.client_code == config.owner_client_code())


@router.get("/api/fno/strategies/{strategy}/trades", response_model=TradesOut)
def trades(strategy: str, found: Found, db: Db) -> TradesOut:
    if strategy not in BY_KEY:
        raise ApiError(404, "strategy_unknown", "No such strategy.")
    items = store.trades_by_key(db, [strategy]).get(strategy, [])
    return TradesOut(key=strategy, trades=[TradeOut(**t) for t in items])


@router.get("/api/fno/sim/calls", response_model=CallsOut)
def calls(found: Found, db: Db, date_: Annotated[date, Query(alias="date")]) -> CallsOut:
    """Every strategy's trades on that past day, as the backtest made them (Replay)."""
    day = date_.isoformat()
    out: list[CallOut] = []
    for key, trades in store.trades_by_key(db).items():
        s = BY_KEY.get(key)
        if s is None or s.pair is not None:  # the chart's Replay shows single options
            continue
        for t in trades:
            if t["day"] == day:
                out.append(CallOut(strategy=key, name=s.name, **t))
    out.sort(key=lambda c: c.entry_ts)
    return CallsOut(day=date_, calls=out)
