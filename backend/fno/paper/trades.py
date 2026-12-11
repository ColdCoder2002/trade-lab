"""Round trips of one option: from flat to flat, with average prices, what closed it and
every charge. Pure: the fills come in, the trips go out."""

from dataclasses import dataclass, field
from decimal import ROUND_HALF_EVEN, Decimal

from backend.analytics.backtest.charges import Charges

PAISA = Decimal("0.01")


@dataclass(frozen=True)
class TradeFill:
    ts: int
    side: str  # buy | sell
    role: str
    qty: int
    price: Decimal
    charges: Charges
    order_id: int


@dataclass
class RoundTrip:
    direction: str  # long | short
    fills: list[TradeFill] = field(default_factory=list)
    entry_qty: int = 0
    entry_value: Decimal = Decimal(0)
    exit_qty: int = 0
    exit_value: Decimal = Decimal(0)
    charges: Charges = field(default_factory=Charges)

    @property
    def closed(self) -> bool:
        return self.exit_qty == self.entry_qty and self.entry_qty > 0

    @property
    def opened_ts(self) -> int:
        return self.fills[0].ts

    @property
    def closed_ts(self) -> int | None:
        return self.fills[-1].ts if self.closed else None

    @property
    def avg_entry(self) -> Decimal:
        return (self.entry_value / self.entry_qty).quantize(PAISA, ROUND_HALF_EVEN)

    @property
    def avg_exit(self) -> Decimal | None:
        if not self.exit_qty:
            return None
        return (self.exit_value / self.exit_qty).quantize(PAISA, ROUND_HALF_EVEN)

    @property
    def closed_by(self) -> str | None:
        return self.fills[-1].role if self.closed else None

    @property
    def gross(self) -> Decimal:
        """P&L on the part already exited, before charges."""
        if not self.exit_qty:
            return Decimal(0)
        cost = self.entry_value / self.entry_qty * self.exit_qty
        made = self.exit_value - cost if self.direction == "long" else cost - self.exit_value
        return made.quantize(PAISA, ROUND_HALF_EVEN)


def round_trips(fills: list[TradeFill]) -> list[RoundTrip]:
    """Fills of one option and product in time order -> its round trips. A fill that goes
    through flat (long 65, sell 130) closes one trip and opens the next with the rest."""
    out: list[RoundTrip] = []
    pos = 0
    trip: RoundTrip | None = None
    for f in sorted(fills, key=lambda x: (x.ts, x.order_id)):
        signed = f.qty if f.side == "buy" else -f.qty
        left = f.qty
        if trip is not None and pos != 0 and (pos > 0) != (signed > 0):
            closing = min(left, abs(pos))
            trip.fills.append(f)
            trip.exit_qty += closing
            trip.exit_value += f.price * closing
            trip.charges = trip.charges + f.charges
            pos += closing if signed > 0 else -closing
            left -= closing
            if pos == 0:
                trip = None
        if left:
            if trip is None:
                trip = RoundTrip("long" if signed > 0 else "short")
                out.append(trip)
            if not any(x is f for x in trip.fills):
                trip.fills.append(f)
                trip.charges = trip.charges + f.charges
            trip.entry_qty += left
            trip.entry_value += f.price * left
            pos += left if signed > 0 else -left
    return out
