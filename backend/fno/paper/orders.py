"""Place, cancel and exit F&O paper orders, with broker-style checks."""

from dataclasses import dataclass
from decimal import Decimal
from typing import cast

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.db.models import FnoContract, FnoOrderCols
from backend.fno.paper import history, ledger, service
from backend.fno.paper.charges import option_charges
from backend.fno.paper.prices import FnoPrices, OptionQuote
from backend.fno.paper.types import CLOSING_ROLES, LIVE, Contract, Kind, Order, Product, Side
from backend.fno.paper.wallet import PAPER, Wallet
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
    source: str = "manual"  # manual | call | watch | auto (a watch signal)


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


def _check_prices(req: OrderRequest, ltp: Decimal, what: str = "the entry") -> Decimal:
    """Validate the price fields; returns the expected entry price."""
    if req.kind == "LIMIT" and req.price is None:
        raise OrderError("Enter a limit price.")
    entry = req.price if req.kind == "LIMIT" and req.price is not None else ltp
    s = 1 if req.side == "buy" else -1
    if req.target is not None and (req.target - entry) * s <= 0:
        raise OrderError(f"Target must be {'above' if s > 0 else 'below'} {what} ({entry}).")
    if req.stop is not None and (req.stop - entry) * s >= 0:
        raise OrderError(f"Stop loss must be {'below' if s > 0 else 'above'} {what} ({entry}).")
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
    opens: bool = False  # opens or adds to a position (capital rules apply)


def _evaluate(
    db: Session,
    user_id: int,
    c: Contract,
    req: OrderRequest,
    q: OptionQuote,
    now: int,
    skip: int | None = None,
    w: Wallet = PAPER,
) -> Check:
    if not 1 <= req.lots <= MAX_LOTS:
        raise OrderError(f"Lots must be between 1 and {MAX_LOTS}.")
    day, _ = _window(req.product, now, c)
    entry = _check_prices(req, q.ltp)
    acc = service.account(db, user_id, w)
    book = service.build_book(db, user_id, acc.opening, clock.ist_day(now), w)
    held = book.qty(c.token, req.product)
    closes = (held > 0 and req.side == "sell") or (held < 0 and req.side == "buy")
    if closes and (req.target is not None or req.stop is not None):
        raise OrderError("This order closes your position: exits can't be added to it.")
    qty = req.lots * c.lot_size
    probe = Order(c.token, req.side, req.product, req.kind, qty)
    money = ledger.order_money(probe, c, held, entry, book.sell_margin_pct)
    charges = option_charges(req.side, qty, entry, day.day).total
    blocked = service.blocked(service.live_orders(db, user_id, w), book, skip)
    available = book.cash - blocked - w.locked
    return Check(entry, money, charges, available, opens=not closes)


def _quote(prices: FnoPrices, token: str) -> OptionQuote:
    q = prices.quotes([token]).get(token)
    if q is None:
        raise OrderError("No price for this option right now. Try again.")
    return q


def place(
    db: Session,
    user_id: int,
    req: OrderRequest,
    prices: FnoPrices,
    now: int,
    w: Wallet = PAPER,
    c: Contract | None = None,
) -> FnoOrderCols:
    """`c`: the contract when the caller already knows it (the simulator's own universe)."""
    c = c or contract(db, req.token, now)
    first = service.sync(db, user_id, prices, now, extra=(c.token,), commit=False, w=w)
    q = first.quotes.get(c.token) or _quote(prices, c.token)
    ck = _evaluate(db, user_id, c, req, q, now, w=w)
    if ck.money + ck.charges > ck.available:
        raise OrderError(
            f"Not enough funds: this order needs {_rs(ck.money + ck.charges)}, "
            f"available {_rs(ck.available)}."
        )
    if not w.sim and ck.opens:
        gate = history.gate(db, user_id, now)
        if gate.blocked:
            raise OrderError(gate.blocked)
    day, _ = _window(req.product, now, c)
    stamp = w.stamp(now)
    row = w.order(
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
        source=req.source,
        placed_at=stamp,
        updated_at=stamp,
    )
    db.add(row)
    db.flush()
    service.sync(db, user_id, prices, now, w=w)
    db.refresh(row)
    return row


def own(db: Session, user_id: int, order_id: int, w: Wallet = PAPER) -> FnoOrderCols:
    row = db.scalar(select(w.order).where(w.order.id == order_id, w.order.user_id == user_id))
    if row is None:
        raise LookupError
    return row


def cancel(db: Session, user_id: int, order_id: int, now: int, w: Wallet = PAPER) -> FnoOrderCols:
    service.lock(db, user_id, w)
    row = own(db, user_id, order_id, w)
    if row.status not in LIVE or row.role in ("SQUAREOFF", "SETTLE"):
        raise OrderError("Only pending orders can be cancelled.")
    row.status, row.reason, row.updated_at = "CANCELLED", "Cancelled by you", w.stamp(now)
    db.commit()
    return row


def exit_position(
    db: Session,
    user_id: int,
    token: str,
    product: Product,
    prices: FnoPrices,
    now: int,
    w: Wallet = PAPER,
    qty: int | None = None,
) -> FnoOrderCols:
    """Close a position at market (after hours: at the next open) and drop its exit orders.
    `qty`: sell only so many units (never more than held); its exit orders stay for the rest."""
    service.sync(db, user_id, prices, now, extra=(token,), commit=False, w=w)
    acc = service.account(db, user_id, w)
    book = service.build_book(db, user_id, acc.opening, clock.ist_day(now), w)
    pos = book.positions.get((token, product))
    if pos is None or pos.qty == 0:
        raise OrderError("No open position in this option.")
    c = pos.contract
    day, _ = _window(product, now, c)
    stamp = w.stamp(now)
    units = abs(pos.qty) if qty is None else min(qty, abs(pos.qty))
    for r in service.live_orders(db, user_id, w) if units == abs(pos.qty) else []:
        if r.token == token and r.product == product and r.role in CLOSING_ROLES:
            r.status, r.reason, r.updated_at = "CANCELLED", "Position exited", stamp
    row = w.order(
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
        qty=units,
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
    db.flush()
    service.sync(db, user_id, prices, now, w=w)
    db.refresh(row)
    return row


def _put_exits(
    db: Session,
    user_id: int,
    c: Contract,
    product: Product,
    qty: int,
    stop: Decimal | None,
    target: Decimal | None,
    trail: Decimal | None,
    ltp: Decimal,
    day: clock.Day,
    now: int,
    w: Wallet,
) -> None:
    """One stop loss and / or target covering a whole position (`qty` negative = short)."""
    stamp = w.stamp(now)
    legs: list[tuple[str, str, Decimal | None, Decimal | None, Decimal | None]] = []
    if target is not None:
        legs.append(("TARGET", "LIMIT", target, None, None))
    if stop is not None:
        legs.append(("STOP", "SLM", None, stop, trail))
    for role, kind, price, trigger, step in legs:
        db.add(
            w.order(
                user_id=user_id,
                token=c.token,
                symbol=c.symbol,
                opt=c.opt,
                strike=c.strike,
                expiry=c.expiry,
                lot_size=c.lot_size,
                side="sell" if qty > 0 else "buy",
                product=product,
                kind=kind,
                role=role,
                qty=abs(qty),
                price=price,
                trigger=trigger,
                trail=step,
                ref_price=ltp,
                status="OPEN",
                reason="",
                valid_day=day.day if product == "MIS" else None,
                active_from=max(now, day.open),
                source="manual",
                placed_at=stamp,
                updated_at=stamp,
            )
        )


def convert(
    db: Session,
    user_id: int,
    token: str,
    prices: FnoPrices,
    now: int,
    w: Wallet = PAPER,
) -> None:
    """Hold an intraday (MIS) position overnight: its fills of today, and its stop loss /
    target, become NRML, so the 15:15 square-off leaves it open. Same margin, no charges.
    Lots of the same option already held overnight are joined: one position with one stop loss
    and target, the overnight ones (the intraday ones when it had none)."""
    first = service.sync(db, user_id, prices, now, extra=(token,), commit=False, w=w)
    acc = service.account(db, user_id, w)
    today = clock.ist_day(now)
    book = service.build_book(db, user_id, acc.opening, today, w)
    pos = book.positions.get((token, "MIS"))
    if pos is None or pos.qty == 0:
        raise OrderError("No open intraday position in this option.")
    held = book.qty(token, "NRML")
    if held * pos.qty < 0:
        raise OrderError("You hold the opposite side overnight. Exit one of the two first.")
    day, after_hours = clock.order_window(now)
    if after_hours or now >= day.square_off:
        raise OrderError("Intraday positions can be held overnight only before 15:15.")
    stamp = w.stamp(now)
    # read here, not through service.fills: those are kept copies, a change to them is not saved
    mine = select(w.fill).where(
        w.fill.user_id == user_id,
        w.fill.token == token,
        w.fill.product == "MIS",
        w.fill.day == today,
    )
    for f in db.scalars(mine):
        f.product = "NRML"
        parent = db.get(w.order, f.order_id)
        if parent is not None:
            parent.product = "NRML"
    live = [r for r in service.live_orders(db, user_id, w) if r.token == token]
    exits = [r for r in live if r.role in ("STOP", "TARGET")]
    if held and exits:
        keep = [r for r in exits if r.product == "NRML"] or exits
        stop = next((r for r in keep if r.role == "STOP"), None)
        target = next((r for r in keep if r.role == "TARGET"), None)
        for r in exits:
            r.status, r.reason, r.updated_at = "CANCELLED", "Joined with the overnight lots", stamp
        _put_exits(
            db,
            user_id,
            pos.contract,
            "NRML",
            held + pos.qty,
            stop.trigger if stop else None,
            target.price if target else None,
            stop.trail if stop else None,
            (first.quotes.get(token) or _quote(prices, token)).ltp,
            day,
            now,
            w,
        )
    for r in live:
        if r.status in LIVE and r.product == "MIS" and r.role in CLOSING_ROLES:
            r.product, r.updated_at = "NRML", stamp
            if r.role in ("STOP", "TARGET"):
                r.valid_day = None  # good till the position closes, like other overnight exits
    db.flush()
    service.sync(db, user_id, prices, now, w=w)


def set_exits(
    db: Session,
    user_id: int,
    token: str,
    product: Product,
    stop: Decimal | None,
    target: Decimal | None,
    trail: Decimal | None,
    prices: FnoPrices,
    now: int,
    w: Wallet = PAPER,
) -> None:
    """Replace an open position's stop loss / target / trailing stop (or add them; None
    removes one). Checked against the live price, like a new order."""
    first = service.sync(db, user_id, prices, now, extra=(token,), commit=False, w=w)
    acc = service.account(db, user_id, w)
    book = service.build_book(db, user_id, acc.opening, clock.ist_day(now), w)
    pos = book.positions.get((token, product))
    if pos is None or pos.qty == 0:
        raise OrderError("No open position in this option.")
    c = pos.contract
    q = first.quotes.get(token) or _quote(prices, token)
    held: Side = "buy" if pos.qty > 0 else "sell"
    probe = OrderRequest(token, held, product, "MARKET", 1, None, target, stop, trail)
    _check_prices(probe, q.ltp, "the current price")
    day, _ = _window(product, now, c)
    stamp = w.stamp(now)
    for r in service.live_orders(db, user_id, w):
        if r.token == token and r.product == product and r.role in ("STOP", "TARGET"):
            r.status, r.reason, r.updated_at = "CANCELLED", "Changed by you", stamp
    _put_exits(db, user_id, c, product, pos.qty, stop, target, trail, q.ltp, day, now, w)
    db.flush()
    service.sync(db, user_id, prices, now, w=w)


def modify(
    db: Session,
    user_id: int,
    order_id: int,
    price: Decimal | None,
    prices: FnoPrices,
    now: int,
    w: Wallet = PAPER,
) -> FnoOrderCols:
    """Change a pending entry's limit price, or send it at market (price None)."""
    service.lock(db, user_id, w)
    row = own(db, user_id, order_id, w)
    first = service.sync(db, user_id, prices, now, extra=(row.token,), commit=False, w=w)
    db.refresh(row)
    if row.status not in LIVE or row.role != "ENTRY":
        raise OrderError("This order is no longer pending.")
    c = service.contract_of(row)
    q = first.quotes.get(row.token) or _quote(prices, row.token)
    req = OrderRequest(
        row.token,
        cast(Side, row.side),
        cast(Product, row.product),
        "MARKET" if price is None else "LIMIT",
        row.qty // row.lot_size,
        price,
        row.target,
        row.stop,
        row.trail,
    )
    ck = _evaluate(db, user_id, c, req, q, now, skip=row.id, w=w)
    if ck.money + ck.charges > ck.available:
        raise OrderError(
            f"Not enough funds: this order needs {_rs(ck.money + ck.charges)}, "
            f"available {_rs(ck.available)}."
        )
    row.kind, row.price = req.kind, price
    row.active_from = max(row.active_from, now)
    row.updated_at = w.stamp(now)
    db.flush()
    service.sync(db, user_id, prices, now, w=w)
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
