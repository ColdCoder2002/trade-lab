"""F&O wallet maths from the list of fills alone, so every rupee traces back to a trade.

Lots are matched first in, first out per contract and product. Cash = opening balance
+ realised P&L - charges - premium paid for open long options - margin blocked for open short
options (an approximate share of the strike value, see backend/reference/fno.py).
"""

from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal

from backend.fno.paper.matching import paise
from backend.fno.paper.types import CLOSING_ROLES, Contract, Order, Product, Role, Side

ZERO = Decimal(0)


@dataclass(frozen=True)
class LedgerFill:
    contract: Contract
    product: Product
    side: Side
    qty: int
    price: Decimal
    day: date
    charges: Decimal
    role: Role = "ENTRY"


@dataclass
class Lot:
    qty: int  # negative = short
    price: Decimal
    day: date


@dataclass
class Position:
    contract: Contract
    product: Product
    lots: list[Lot] = field(default_factory=list)
    realized: Decimal = ZERO
    realized_today: Decimal = ZERO
    charges: Decimal = ZERO
    charges_today: Decimal = ZERO
    closes_today: list[Decimal] = field(default_factory=list)  # P&L of each closing fill today
    stops_today: int = 0  # stop-loss exits today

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


def _apply(pos: Position, f: LedgerFill, today: date) -> None:
    left = f.qty if f.side == "buy" else -f.qty
    closed = ZERO
    closing = False
    while left and pos.lots and (pos.lots[0].qty > 0) != (left > 0):
        lot = pos.lots[0]
        q = min(abs(left), abs(lot.qty))
        closed += (f.price - lot.price) * q if lot.qty > 0 else (lot.price - f.price) * q
        closing = True
        lot.qty += q if lot.qty < 0 else -q
        left += -q if left > 0 else q
        if lot.qty == 0:
            pos.lots.pop(0)
    if left:
        pos.lots.append(Lot(left, f.price, f.day))
    pos.realized += closed
    pos.charges += f.charges
    if f.day == today:
        pos.charges_today += f.charges
        if closing:
            pos.realized_today += closed
            pos.closes_today.append(closed)
            if f.role == "STOP":
                pos.stops_today += 1


def short_margin(contract: Contract, qty: int, pct: Decimal) -> Decimal:
    return paise(contract.strike * abs(qty) * pct / 100)


@dataclass
class Book:
    positions: dict[tuple[str, Product], Position]
    opening: Decimal
    sell_margin_pct: Decimal
    today: date

    @property
    def realized(self) -> Decimal:
        return sum((p.realized for p in self.positions.values()), ZERO)

    @property
    def charges(self) -> Decimal:
        return sum((p.charges for p in self.positions.values()), ZERO)

    @property
    def premium_held(self) -> Decimal:
        """Premium paid for the long options still open."""
        return sum((p.cost for p in self.positions.values() if p.qty > 0), ZERO)

    @property
    def margin_held(self) -> Decimal:
        """Margin blocked for the short options still open."""
        return sum(
            (
                short_margin(p.contract, p.qty, self.sell_margin_pct)
                for p in self.positions.values()
                if p.qty < 0
            ),
            ZERO,
        )

    @property
    def cash(self) -> Decimal:
        """Free cash before money set aside for pending orders."""
        return self.opening + self.realized - self.charges - self.premium_held - self.margin_held

    def qty(self, token: str, product: Product) -> int:
        pos = self.positions.get((token, product))
        return pos.qty if pos else 0

    @property
    def open_positions(self) -> list[Position]:
        return [p for p in self.positions.values() if p.qty]


def build(
    fills: Iterable[LedgerFill], opening: Decimal, sell_margin_pct: Decimal, today: date
) -> Book:
    positions: dict[tuple[str, Product], Position] = {}
    for f in fills:
        key = (f.contract.token, f.product)
        pos = positions.get(key)
        if pos is None:
            pos = positions[key] = Position(f.contract, f.product)
        _apply(pos, f, today)
    return Book(positions, opening, sell_margin_pct, today)


def order_money(o: Order, contract: Contract, held: int, price: Decimal, pct: Decimal) -> Decimal:
    """Money a pending order needs: only the part that opens or adds to a position (premium
    for a buy, margin for a sale)."""
    if o.role in CLOSING_ROLES:
        return ZERO
    closes = (held > 0 and o.side == "sell") or (held < 0 and o.side == "buy")
    opening = o.qty - (min(o.qty, abs(held)) if closes else 0)
    if opening <= 0:
        return ZERO
    if o.side == "buy":
        return paise(price * opening)
    return short_margin(contract, opening, pct)


def check(fills: Iterable[LedgerFill], book: Book) -> list[str]:
    """Reconcile the book with the raw fills: quantity per contract, charges, and for every
    closed position, FIFO profit = money in - money out. Empty list = all good."""
    qty: dict[tuple[str, Product], int] = {}
    flow: dict[tuple[str, Product], Decimal] = {}
    charges = ZERO
    for f in fills:
        key = (f.contract.token, f.product)
        sign = 1 if f.side == "buy" else -1
        qty[key] = qty.get(key, 0) + sign * f.qty
        flow[key] = flow.get(key, ZERO) - sign * f.price * f.qty
        charges += f.charges
    problems: list[str] = []
    if paise(charges) != paise(book.charges):
        problems.append(f"charges {paise(book.charges)} != fills {paise(charges)}")
    for key, q in qty.items():
        pos = book.positions.get(key)
        held = pos.qty if pos else 0
        if held != q:
            problems.append(f"{key[0]}/{key[1]} qty {held} != fills {q}")
        elif q == 0 and pos is not None and paise(pos.realized) != paise(flow[key]):
            problems.append(
                f"{key[0]}/{key[1]} P&L {paise(pos.realized)} != cash {paise(flow[key])}"
            )
    return problems


def closed_by_fill(fills: Iterable[LedgerFill]) -> list[Decimal]:
    """The profit or loss each fill booked by closing earlier lots (before charges), in the
    order given; zero for a fill that only opened or added."""
    positions: dict[tuple[str, Product], Position] = {}
    out: list[Decimal] = []
    for f in fills:
        key = (f.contract.token, f.product)
        pos = positions.get(key)
        if pos is None:
            pos = positions[key] = Position(f.contract, f.product)
        before = pos.realized
        _apply(pos, f, date.min)
        out.append(pos.realized - before)
    return out
