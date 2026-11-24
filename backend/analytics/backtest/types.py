"""Engine inputs and outputs."""

from collections.abc import Callable
from dataclasses import dataclass, field
from decimal import Decimal
from typing import Literal

from backend.analytics.backtest.charges import Charges

Side = Literal["long", "short"]
ExitReason = Literal["SIGNAL", "SL", "TARGET", "TRAILING_SL", "TIME", "SQUAREOFF", "END_OF_DATA"]


@dataclass(frozen=True, slots=True)
class Candle:
    ts: int  # candle start, epoch seconds
    open: Decimal
    high: Decimal
    low: Decimal
    close: Decimal
    volume: int = 0


# finer candles inside one candle (precise mode); None when not stored
Intrabar = Callable[[Candle], list[Candle] | None]


@dataclass(frozen=True)
class Trade:
    side: Side
    entry_ts: int
    entry_price: Decimal
    exit_ts: int
    exit_price: Decimal
    qty: int
    exit_reason: ExitReason
    gross_pnl: Decimal
    charges: Charges
    bars_held: int
    is_open: bool = False
    ambiguous: bool = False
    alt_gross_pnl: Decimal | None = None  # P&L if the other level had been hit first
    # what the exit looked like, for plain-language reasons
    initial_stop: Decimal | None = None
    stop: Decimal | None = None  # stop level when the trade closed
    target: Decimal | None = None
    best_price: Decimal | None = None  # best high (low for shorts) while open
    gap: bool = False

    @property
    def net_pnl(self) -> Decimal:
        return self.gross_pnl - self.charges.total

    @property
    def pnl_pct(self) -> Decimal:
        cost = self.entry_price * self.qty
        return (self.net_pnl / cost * 100) if cost else Decimal(0)


@dataclass(frozen=True)
class EquityPoint:
    ts: int
    equity: Decimal
    in_position: bool


@dataclass
class RunResult:
    capital: Decimal
    trades: list[Trade] = field(default_factory=list)
    equity: list[EquityPoint] = field(default_factory=list)
    ambiguous: int = 0
    resolved_by_intrabar: int = 0
