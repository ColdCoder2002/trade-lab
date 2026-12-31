"""What a strategy sees and what it says. The backtest and (later) the live caller hand a
strategy the same Context at every 5-minute close, so a rule that made money on past days is
exactly the rule that sends live calls.

A strategy only reads the context and returns a Signal or None: buy a call (Nifty up) or a put
(Nifty down), with the stop and the target as Nifty levels. Which option, how many lots, fills,
charges and exits are the engine's job, the same for every strategy.
"""

from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal

from backend.fno.paper.types import Opt


@dataclass(frozen=True)
class Candle:
    ts: int  # start, epoch seconds
    open: Decimal  # rupees (index points)
    high: Decimal
    low: Decimal
    close: Decimal


@dataclass(frozen=True)
class Context:
    day: date
    now: int  # epoch seconds: the close of the last candle in `today`
    today: tuple[Candle, ...]  # today's closed 5-minute candles
    history: tuple[Candle, ...]  # the sessions before (5-minute)
    levels: Mapping[str, tuple[Decimal, ...]] = field(default_factory=dict)  # PDH, ORH, VWAP...
    day_type: str = "Forming"
    expiry_day: bool = False
    trades_today: int = 0  # this strategy's trades so far today

    @property
    def last(self) -> Candle:
        return self.today[-1]

    def level(self, kind: str) -> Decimal | None:
        found = self.levels.get(kind)
        return found[0] if found else None


@dataclass(frozen=True)
class Signal:
    side: Opt  # CE = Nifty up, PE = Nifty down
    stop: Decimal  # Nifty level
    target: Decimal  # Nifty level
    reason: str = ""

    def valid_at(self, spot: Decimal) -> bool:
        """Stop and target on the right sides of the price."""
        if self.side == "CE":
            return self.stop < spot < self.target
        return self.target < spot < self.stop


@dataclass(frozen=True)
class PairRule:
    """Buy a call and a put together on the expiry day, right after 09:20, and sell both
    together: a big move either way pays. Every price here is the two premiums added up. The
    best price of the day is only known afterwards, so the exit trails it."""

    width: int  # points from the ATM strike: 0 = straddle, 100 = strangle
    stop_pct: Decimal = Decimal(30)  # sold when down this much from the entry
    arm_pct: Decimal = Decimal(50)  # once up this much ...
    give_pct: Decimal = Decimal(30)  # ... sold when this share of the best profit is gone

    def floor(self, entry: Decimal, peak: Decimal) -> Decimal:
        """Both are sold at or under this price."""
        if peak >= entry * (100 + self.arm_pct) / 100:
            return peak - (peak - entry) * self.give_pct / 100
        return entry * (100 - self.stop_pct) / 100


@dataclass(frozen=True)
class Strategy:
    key: str
    name: str
    decide: Callable[[Context], Signal | None]
    idea: str = ""  # one line for the report card
    version: int = 1  # bump when the rule changes (its stored results are then redone)
    alerts: bool = False  # live calls only when the owner switches it on (and it passes)
    kind: str = ""  # "breakout": fires on the break itself, before the day type can say trend
    pair: PairRule | None = None  # a straddle / strangle: `decide` is not used


TREND_UP, TREND_DOWN = "TREND_UP", "TREND_DOWN"
NARROW_OR = Decimal("0.5")  # same rule as the day type: opening range <= half of yesterday's
NARROW_CPR_PCT = Decimal("0.25")  # CPR width under this % of the pivot


def counter_trend(sig: Signal, day_type: str) -> bool:
    """A put on a trend-up day or a call on a trend-down day: never traded, never called."""
    return (day_type == TREND_UP and sig.side == "PE") or (
        day_type == TREND_DOWN and sig.side == "CE"
    )


def trend_sign(ctx: Context) -> bool:
    """A sign that today can trend, known before the day type says so: a narrow opening range
    or a narrow CPR."""
    orh, orl = ctx.level("ORH"), ctx.level("ORL")
    pdh, pdl = ctx.level("PDH"), ctx.level("PDL")
    if orh and orl and pdh and pdl and pdh > pdl and orh - orl <= NARROW_OR * (pdh - pdl):
        return True
    tc, bc, p = ctx.level("TC"), ctx.level("BC"), ctx.level("P")
    if tc is None or bc is None or not p:
        return False
    return abs(tc - bc) / p * 100 < NARROW_CPR_PCT
