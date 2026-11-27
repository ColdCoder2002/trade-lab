"""Wallet maths from the list of fills alone, so every rupee can be traced back to a trade.

Lots are matched first in, first out. Cash = opening balance + realised P&L - charges
- cost of delivery shares held - margin held for open intraday positions - own money in MTF
positions - MTF interest (paid on closed lots, accrued on open ones).
"""

from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal

from backend.paper.matching import paise
from backend.paper.types import CLOSING_ROLES, Order, Product, Side

ZERO = Decimal(0)


@dataclass(frozen=True)
class MtfRule:
    leverage: Decimal  # the cap (value / own money)
    daily_rate: Decimal  # interest a calendar day on the funded part
    margins: Mapping[str, Decimal] = field(default_factory=dict)  # token -> NSE margin %

    def lev(self, token: str) -> Decimal:
        """Each stock: 100 / its margin %, never above the cap (cap when unknown)."""
        m = self.margins.get(token)
        return min(self.leverage, Decimal(100) / m) if m else self.leverage  # same as mtf.leverage

    def funded(self, cost: Decimal, token: str) -> Decimal:
        return cost - cost / self.lev(token)

    def interest(self, cost: Decimal, days: int, token: str) -> Decimal:
        return self.funded(cost, token) * self.daily_rate * max(days, 0)


DEFAULT_MTF = MtfRule(Decimal(4), Decimal("0.00041"))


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
    interest: Decimal = ZERO  # MTF interest on lots already sold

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


def _apply(pos: Position, f: LedgerFill, today: date, mtf: MtfRule) -> None:
    signed = f.qty if f.side == "buy" else -f.qty
    left = signed
    while left and pos.lots and (pos.lots[0].qty > 0) != (left > 0):
        lot = pos.lots[0]
        q = min(abs(left), abs(lot.qty))
        pnl = (f.price - lot.price) * q if lot.qty > 0 else (lot.price - f.price) * q
        if pos.product == "MTF":
            # From the buy day to the day before the sell.
            pos.interest += mtf.interest(lot.price * q, (f.day - lot.day).days, pos.token)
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
    today: date
    mtf: MtfRule = DEFAULT_MTF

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

    def _mtf(self) -> list[Position]:
        return [p for p in self.positions.values() if p.product == "MTF"]

    @property
    def mtf_cost(self) -> Decimal:
        return sum((p.cost for p in self._mtf()), ZERO)

    @property
    def mtf_margin(self) -> Decimal:
        """Own money in open MTF positions; the rest is funded by the broker."""
        return paise(sum((p.cost / self.mtf.lev(p.token) for p in self._mtf()), ZERO))

    @property
    def mtf_funded(self) -> Decimal:
        return self.mtf_cost - self.mtf_margin

    def accrued(self, pos: Position) -> Decimal:
        return sum(
            (
                self.mtf.interest(lot.price * lot.qty, (self.today - lot.day).days, pos.token)
                for lot in pos.lots
            ),
            ZERO,
        )

    @property
    def interest(self) -> Decimal:
        """MTF interest so far: on sold lots plus accrued on open ones."""
        return paise(sum((p.interest + self.accrued(p) for p in self._mtf()), ZERO))

    @property
    def cash(self) -> Decimal:
        """Free cash before money set aside for pending orders."""
        return (
            self.opening
            + self.realized
            - self.charges
            - self.delivery_cost
            - self.intraday_margin
            - self.mtf_margin
            - self.interest
        )

    def qty(self, token: str, product: Product) -> int:
        pos = self.positions.get((token, product))
        return pos.qty if pos else 0


def build(
    fills: Iterable[LedgerFill],
    opening: Decimal,
    leverage: Decimal,
    today: date,
    mtf: MtfRule = DEFAULT_MTF,
) -> Book:
    positions: dict[tuple[str, Product], Position] = {}
    for f in fills:
        key = (f.token, f.product)
        pos = positions.get(key)
        if pos is None:
            pos = positions[key] = Position(f.token, f.symbol, f.product)
        _apply(pos, f, today, mtf)
    return Book(positions, opening, leverage, today, mtf)


def order_margin(
    o: Order,
    held: int,
    price: Decimal,
    leverage: Decimal,
    mtf_leverage: Decimal = DEFAULT_MTF.leverage,
) -> Decimal:
    """Money a pending order needs: only the part that opens or adds to a position."""
    if o.role in CLOSING_ROLES:
        return ZERO
    closes = (held > 0 and o.side == "sell") or (held < 0 and o.side == "buy")
    opening = o.qty - (min(o.qty, abs(held)) if closes else 0)
    if o.product == "CNC":
        return paise(price * opening) if o.side == "buy" else ZERO
    if o.product == "MTF":
        return paise(price * opening / mtf_leverage) if o.side == "buy" else ZERO
    return paise(price * opening / leverage)


def check(fills: Iterable[LedgerFill], book: Book) -> list[str]:
    """Reconcile the book with the raw fills: shares per stock, charges, and for every closed
    position, FIFO profit = money in - money out. Empty list = all good."""
    qty: dict[tuple[str, Product], int] = {}
    flow: dict[tuple[str, Product], Decimal] = {}
    charges = ZERO
    for f in fills:
        key = (f.token, f.product)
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
            problems.append(f"{key[0]}/{key[1]} shares {held} != fills {q}")
        elif q == 0 and pos is not None and paise(pos.realized) != paise(flow[key]):
            problems.append(
                f"{key[0]}/{key[1]} P&L {paise(pos.realized)} != cash {paise(flow[key])}"
            )
    return problems
