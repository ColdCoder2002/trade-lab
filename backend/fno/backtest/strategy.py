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
class Strategy:
    key: str
    name: str
    decide: Callable[[Context], Signal | None]
    idea: str = ""  # one line for the report card
    version: int = 1  # bump when the rule changes (its stored results are then redone)
    alerts: bool = False  # live calls only when the owner switches it on (and it passes)
