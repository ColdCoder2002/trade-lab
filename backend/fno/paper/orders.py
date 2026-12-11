"""Place, cancel and exit F&O paper orders, with broker-style checks."""

from dataclasses import dataclass
from datetime import UTC, datetime
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.db.models import FnoContract, FnoPaperOrder
from backend.fno.paper import ledger, service
from backend.fno.paper.charges import option_charges
from backend.fno.paper.prices import FnoPrices, OptionQuote
from backend.fno.paper.types import CLOSING_ROLES, LIVE, Contract, Kind, Order, Product, Side
from backend.paper import clock

MAX_LOTS = 100  # per order (same cap as the order box)


class OrderError(Exception):
    """A check failed; the message is shown to the user as is."""


@dataclass(frozen=True)
class OrderRequest:
    token: str
    side: Side
    product: Product
    kind: Kind  # MARKET | LIMIT
    lots: int
    price: Decimal | None = None
    target: Decimal | None = None
    stop: Decimal | None = None
    trail: Decimal | None = None  # trailing step, premium points (needs a stop)


def _rs(v: Decimal) -> str:
    return f"₹{v:,.2f}"


def contract(db: Session, token: str, now: int) -> Contract:
    row = db.get(FnoContract, token)
    if row is None or row.kind not in ("CE", "PE") or row.strike is None:
        raise OrderError("This option is not available.")
    if row.expiry < clock.ist_day(now) or now >= clock.session(row.expiry).close:
        raise OrderError("This option has expired.")
    return Contract(row.token, row.symbol, row.kind, row.strike, row.expiry, row.lot_size)  # type: ignore[arg-type]


def _window(product: Product, now: int, c: Contract) -> tuple[clock.Day, bool]:
    day, after_hours = clock.order_window(now)
    if day.day > c.expiry:
        raise OrderError("This option expires before the next session.")
    if product == "MIS" and not after_hours and now >= day.square_off:
        raise OrderError("Intraday orders close at 15:15. Use Overnight (NRML).")
    return day, after_hours


def _check_prices(req: OrderRequest, ltp: Decimal) -> Decimal:
    """Validate the price fields; returns the expected entry price."""
    if req.kind == "LIMIT" and req.price is None:
        raise OrderError("Enter a limit price.")
    entry = req.price if req.kind == "LIMIT" and req.price is not None else ltp
    s = 1 if req.side == "buy" else -1
    if req.target is not None and (req.target - entry) * s <= 0:
        raise OrderError(f"Target must be {'above' if s > 0 else 'below'} the entry ({entry}).")
    if req.stop is not None and (req.stop - entry) * s >= 0:
        raise OrderError(f"Stop loss must be {'below' if s > 0 else 'above'} the entry ({entry}).")
    if req.trail is not None:
        if req.stop is None:
            raise OrderError("A trailing stop needs a stop loss.")
        if req.trail <= 0:
            raise OrderError("The trailing step must be above 0.")
    return entry


@dataclass(frozen=True)
class Check:
    entry: Decimal
    money: Decimal  # premium (buy) or margin (sale) this order needs
    charges: Decimal
    available: Decimal


def _evaluate(
    db: Session, user_id: int, c: Contract, req: OrderRequest, q: OptionQuote, now: int
) -> Check:
    if not 1 <= req.lots <= MAX_LOTS:
        raise OrderError(f"Lots must be between 1 and {MAX_LOTS}.")
    day, _ = _window(req.product, now, c)
    entry = _check_prices(req, q.ltp)
    acc = service.account(db, user_id)
    book = service.build_book(db, user_id, acc.opening, clock.ist_day(now))
    held = book.qty(c.token, req.product)
    closes = (held > 0 and req.side == "sell") or (held < 0 and req.side == "buy")
    if closes and (req.target is not None or req.stop is not None):
        raise OrderError("This order closes your position: exits can't be added to it.")
    qty = req.lots * c.lot_size
    probe = Order(c.token, req.side, req.product, req.kind, qty)
    money = ledger.order_money(probe, c, held, entry, book.sell_margin_pct)
    charges = option_charges(req.side, qty, entry, day.day).total
    available = book.cash - service.blocked(service.live_orders(db, user_id), book)
    return Check(entry, money, charges, available)


def _quote(prices: FnoPrices, token: str) -> OptionQuote:
    q = prices.quotes([token]).get(token)
    if q is None:
        raise OrderError("No price for this option right now. Try again.")
    return q


def place(
    db: Session, user_id: int, req: OrderRequest, prices: FnoPrices, now: int
) -> FnoPaperOrder:
    c = contract(db, req.token, now)
    first = service.sync(db, user_id, prices, now, extra=(c.token,))
    q = first.quotes.get(c.token) or _quote(prices, c.token)
    ck = _evaluate(db, user_id, c, req, q, now)
    if ck.money + ck.charges > ck.available:
        raise OrderError(
            f"Not enough funds: this order needs {_rs(ck.money + ck.charges)}, "
            f"available {_rs(ck.available)}."
        )
    day, _ = _window(req.product, now, c)
    stamp = datetime.now(UTC)
    row = FnoPaperOrder(
        user_id=user_id,
        token=c.token,
        symbol=c.symbol,
        opt=c.opt,
        strike=c.strike,
        expiry=c.expiry,
        lot_size=c.lot_size,
        side=req.side,
        product=req.product,
        kind=req.kind,
        role="ENTRY",
        qty=req.lots * c.lot_size,
        price=req.price if req.kind == "LIMIT" else None,
        target=req.target,
        stop=req.stop,
        trail=req.trail,
        ref_price=q.ltp,
        status="OPEN",
        reason="",
        valid_day=day.day,
        active_from=max(now, day.open),
        source="manual",
        placed_at=stamp,
        updated_at=stamp,
    )
    db.add(row)
    db.commit()
    service.sync(db, user_id, prices, now)
    db.refresh(row)
    return row


def own(db: Session, user_id: int, order_id: int) -> FnoPaperOrder:
    row = db.scalar(
        select(FnoPaperOrder).where(FnoPaperOrder.id == order_id, FnoPaperOrder.user_id == user_id)
    )
    if row is None:
        raise LookupError
    return row


def cancel(db: Session, user_id: int, order_id: int) -> FnoPaperOrder:
    row = own(db, user_id, order_id)
    if row.status not in LIVE or row.role in ("SQUAREOFF", "SETTLE"):
        raise OrderError("Only pending orders can be cancelled.")
    row.status, row.reason, row.updated_at = "CANCELLED", "Cancelled by you", datetime.now(UTC)
    db.commit()
    return row


def exit_position(
    db: Session, user_id: int, token: str, product: Product, prices: FnoPrices, now: int
) -> FnoPaperOrder:
    """Close a position at market (after hours: at the next open) and drop its exit orders."""
    service.sync(db, user_id, prices, now, extra=(token,))
    acc = service.account(db, user_id)
    book = service.build_book(db, user_id, acc.opening, clock.ist_day(now))
    pos = book.positions.get((token, product))
    if pos is None or pos.qty == 0:
        raise OrderError("No open position in this option.")
    c = pos.contract
    day, _ = _window(product, now, c)
    stamp = datetime.now(UTC)
    for r in service.live_orders(db, user_id):
        if r.token == token and r.product == product and r.role in CLOSING_ROLES:
            r.status, r.reason, r.updated_at = "CANCELLED", "Position exited", stamp
    row = FnoPaperOrder(
        user_id=user_id,
        token=c.token,
        symbol=c.symbol,
        opt=c.opt,
        strike=c.strike,
        expiry=c.expiry,
        lot_size=c.lot_size,
        side="sell" if pos.qty > 0 else "buy",
        product=product,
        kind="MARKET",
        role="EXIT",
        qty=abs(pos.qty),
        ref_price=_quote(prices, token).ltp,
        status="OPEN",
        reason="",
        valid_day=day.day,
        active_from=max(now, day.open),
        source="manual",
        placed_at=stamp,
        updated_at=stamp,
    )
    db.add(row)
    db.commit()
    service.sync(db, user_id, prices, now)
    db.refresh(row)
    return row


def atm_lot(db: Session, prices: FnoPrices, underlying: str, spot: Decimal, now: int) -> Decimal:
    """Cost of one lot of the nearest-expiry at-the-money option (the cheaper of CE / PE)."""
    today = clock.ist_day(now)
    rows = list(
        db.scalars(
            select(FnoContract).where(
                FnoContract.underlying == underlying,
                FnoContract.kind.in_(("CE", "PE")),
                FnoContract.expiry >= today,
            )
        )
    )
    if not rows:
        raise OrderError("F&O contracts are not loaded yet.")
    expiry = min(r.expiry for r in rows)
    near = [r for r in rows if r.expiry == expiry and r.strike is not None]
    atm = min({r.strike for r in near if r.strike is not None}, key=lambda k: abs(k - spot))
    pair = [r for r in near if r.strike == atm]
    quotes = prices.quotes([r.token for r in pair])
    costs = [quotes[r.token].ltp * r.lot_size for r in pair if r.token in quotes]
    if not costs:
        raise OrderError("No price for the at-the-money options right now. Try again.")
    return min(costs)
