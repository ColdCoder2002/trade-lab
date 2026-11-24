"""Wallet maths from the list of fills alone, so every rupee can be traced back to a trade.

Lots are matched first in, first out. Cash = opening balance + realised P&L - charges
- cost of delivery shares held - margin held for open intraday positions.
"""

from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal

from backend.paper.matching import paise
from backend.paper.types import CLOSING_ROLES, Order, Product, Side

ZERO = Decimal(0)


@dataclass(frozen=True)
class LedgerFill:
    token: str
    symbol: str
    product: Product
    side: Side
    qty: int
    price: Decimal
    day: date
    charges: Decimal


@dataclass
class Lot:
    qty: int  # negative = short
    price: Decimal
    day: date


@dataclass
class Position:
    token: str
    symbol: str
    product: Product
    lots: list[Lot] = field(default_factory=list)
    realized: Decimal = ZERO
    realized_today: Decimal = ZERO
    charges: Decimal = ZERO
    charges_today: Decimal = ZERO
    traded_today: bool = False

    @property
    def qty(self) -> int:
        return sum(lot.qty for lot in self.lots)

    @property
    def cost(self) -> Decimal:
        return sum((lot.price * abs(lot.qty) for lot in self.lots), ZERO)

    @property
    def avg(self) -> Decimal | None:
        q = abs(self.qty)
        return paise(self.cost / q) if q else None

    def lots_where(self, today: date, held_before: bool) -> list[Lot]:
        return [lot for lot in self.lots if (lot.day < today) == held_before]


def _apply(pos: Position, f: LedgerFill, today: date) -> None:
    signed = f.qty if f.side == "buy" else -f.qty
    left = signed
    while left and pos.lots and (pos.lots[0].qty > 0) != (left > 0):
        lot = pos.lots[0]
        q = min(abs(left), abs(lot.qty))
        pnl = (f.price - lot.price) * q if lot.qty > 0 else (lot.price - f.price) * q
        pos.realized += pnl
        if f.day == today:
            pos.realized_today += pnl
        lot.qty += q if lot.qty < 0 else -q
        left += -q if left > 0 else q
        if lot.qty == 0:
            pos.lots.pop(0)
    if left:
        pos.lots.append(Lot(left, f.price, f.day))
    pos.charges += f.charges
    if f.day == today:
        pos.charges_today += f.charges
        pos.traded_today = True


@dataclass
class Book:
    positions: dict[tuple[str, Product], Position]
    opening: Decimal
    leverage: Decimal

    @property
    def realized(self) -> Decimal:
        return sum((p.realized for p in self.positions.values()), ZERO)

    @property
    def charges(self) -> Decimal:
        return sum((p.charges for p in self.positions.values()), ZERO)

    @property
    def delivery_cost(self) -> Decimal:
        return sum((p.cost for p in self.positions.values() if p.product == "CNC"), ZERO)

    @property
    def intraday_margin(self) -> Decimal:
        mis = (p.cost for p in self.positions.values() if p.product == "MIS")
        return paise(sum(mis, ZERO) / self.leverage)

    @property
    def cash(self) -> Decimal:
        """Free cash before money set aside for pending orders."""
        return (
            self.opening + self.realized - self.charges - self.delivery_cost - self.intraday_margin
        )

    def qty(self, token: str, product: Product) -> int:
        pos = self.positions.get((token, product))
        return pos.qty if pos else 0


def build(fills: Iterable[LedgerFill], opening: Decimal, leverage: Decimal, today: date) -> Book:
    positions: dict[tuple[str, Product], Position] = {}
    for f in fills:
        key = (f.token, f.product)
        pos = positions.get(key)
        if pos is None:
            pos = positions[key] = Position(f.token, f.symbol, f.product)
        _apply(pos, f, today)
    return Book(positions, opening, leverage)


def order_margin(o: Order, held: int, price: Decimal, leverage: Decimal) -> Decimal:
    """Money a pending order needs: only the part that opens or adds to a position."""
    if o.role in CLOSING_ROLES:
        return ZERO
    closes = (held > 0 and o.side == "sell") or (held < 0 and o.side == "buy")
    opening = o.qty - (min(o.qty, abs(held)) if closes else 0)
    if o.product == "CNC":
        return paise(price * opening) if o.side == "buy" else ZERO
    return paise(price * opening / leverage)
