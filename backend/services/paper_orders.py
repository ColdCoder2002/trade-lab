"""Place, preview, modify, cancel and exit paper orders, with broker-style checks."""

from dataclasses import dataclass, replace
from datetime import UTC, datetime
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from backend.db.models import Instrument, JournalEntry, PaperOrder
from backend.paper import clock, ledger
from backend.paper.types import CLOSING_ROLES, LIVE, LONG_ONLY, Kind, Order, Product, Side
from backend.reference import paper as rules
from backend.services import paper
from backend.services.paper_prices import LiveQuote, Prices

ZERO = Decimal(0)


class OrderError(Exception):
    """A check failed; the message is shown to the user as is."""


@dataclass(frozen=True)
class OrderRequest:
    side: Side
    product: Product
    kind: Kind
    qty: int
    price: Decimal | None = None
    trigger: Decimal | None = None
    target: Decimal | None = None
    stop: Decimal | None = None
    source: str = "manual"
    journal_entry_id: int | None = None


@dataclass(frozen=True)
class Preview:
    ref_price: Decimal
    margin: Decimal
    charges: Decimal
    available: Decimal
    amo: bool
    valid_day: str
    leverage: Decimal = Decimal(1)  # of this product for this stock (1 = delivery)


def _rs(v: Decimal) -> str:
    return f"Rs {v:,.2f}"


def _shape(req: OrderRequest) -> OrderRequest:
    """Keep only the prices this order type uses."""
    price = req.price if req.kind in ("LIMIT", "SL") else None
    trigger = req.trigger if req.kind in ("SL", "SLM") else None
    return replace(req, price=price, trigger=trigger)


def _check_prices(req: OrderRequest, ltp: Decimal) -> Decimal:
    """Validate the price fields; returns the expected entry price."""
    if req.kind in ("LIMIT", "SL") and req.price is None:
        raise OrderError("Enter a limit price.")
    if req.kind in ("SL", "SLM"):
        if req.trigger is None:
            raise OrderError("Enter a trigger price.")
        if req.side == "buy" and req.trigger <= ltp:
            raise OrderError(f"Buy stop trigger must be above the last price ({ltp}).")
        if req.side == "sell" and req.trigger >= ltp:
            raise OrderError(f"Sell stop trigger must be below the last price ({ltp}).")
    if req.kind == "SL" and req.price is not None and req.trigger is not None:
        if req.side == "buy" and req.price < req.trigger:
            raise OrderError("For a buy SL order the limit price must be at or above the trigger.")
        if req.side == "sell" and req.price > req.trigger:
            raise OrderError("For a sell SL order the limit price must be at or below the trigger.")
    entry = req.price or req.trigger or ltp
    s = 1 if req.side == "buy" else -1
    if req.target is not None and (req.target - entry) * s <= 0:
        raise OrderError(
            f"Target must be {'above' if s > 0 else 'below'} the entry price ({entry})."
        )
    if req.stop is not None and (req.stop - entry) * s >= 0:
        raise OrderError(
            f"Stop-loss must be {'below' if s > 0 else 'above'} the entry price ({entry})."
        )
    return entry


def _check_window(req: OrderRequest, now: int) -> tuple[clock.Day, bool]:
    day, amo = clock.order_window(now)
    if req.product == "MIS" and not amo and now >= day.square_off:
        raise OrderError("Intraday (MIS) orders close at 15:15. Use delivery (CNC).")
    return day, amo


def _tradable(inst: Instrument) -> None:
    if inst.kind != "EQ":
        raise OrderError("Only stocks can be traded here (indices come with F&O later).")


def _evaluate(
    db: Session,
    user_id: int,
    inst: Instrument,
    req: OrderRequest,
    quote: LiveQuote,
    now: int,
    skip: int | None = None,
) -> Preview:
    _tradable(inst)
    day, amo = _check_window(req, now)
    entry = _check_prices(req, quote.ltp)
    acc = paper.account(db, user_id)
    today = clock.ist_day(now)
    book = paper.build_book(db, user_id, acc.opening, today)
    rows = paper.live_orders(db, user_id)
    if req.product in LONG_ONLY and req.side == "sell":
        if req.target is not None or req.stop is not None:
            raise OrderError("Target / stop-loss can't be added to a delivery sell.")
        pending = sum(
            r.qty
            for r in rows
            if r.token == inst.token
            and r.product == req.product
            and r.side == "sell"
            and r.id != skip
        )
        free = book.qty(inst.token, req.product) - pending
        if req.qty > free:
            raise OrderError(f"You can sell at most {max(free, 0)} shares of {inst.symbol}.")
    held = book.qty(inst.token, req.product)
    probe = Order(inst.token, req.side, req.product, req.kind, req.qty)
    if req.product == "MTF" and req.side == "buy" and inst.token not in book.mtf.margins:
        raise OrderError(f"{inst.symbol} is not available for MTF. Use delivery (CNC).")
    lev = book.mtf.lev(inst.token) if req.product == "MTF" else book.leverage
    margin = ledger.order_margin(probe, held, entry, book.leverage, book.mtf.lev(inst.token))
    prof = paper.profile(db, acc)
    charges = paper.paper_charges(prof, req.product, req.side, req.qty, entry, day.day).total
    available = book.cash - paper.blocked(rows, book, skip)
    lev = lev if req.product != "CNC" else Decimal(1)
    return Preview(entry, margin, charges, available, amo, day.day.isoformat(), lev)


def _quote(prices: Prices, token: str) -> LiveQuote:
    q = prices.quotes([token]).get(token)
    if q is None:
        raise OrderError("No price for this stock right now. Try again.")
    return q


def preview(
    db: Session, user_id: int, inst: Instrument, req: OrderRequest, prices: Prices, now: int
) -> Preview:
    _tradable(inst)
    return _evaluate(db, user_id, inst, _shape(req), _quote(prices, inst.token), now)


def guard(db: Session, user_id: int, inst: Instrument, now: int) -> None:
    """Board / auto buys: no duplicates, at most 10 stocks open, at most 3 per industry."""
    book = paper.build_book(db, user_id, paper.account(db, user_id).opening, clock.ist_day(now))
    open_tokens = {tok for (tok, _), p in book.positions.items() if p.qty}
    open_tokens |= {
        r.token for r in paper.live_orders(db, user_id) if r.role == "ENTRY" and r.side == "buy"
    }
    if inst.token in open_tokens:
        raise OrderError(f"You already hold {inst.symbol} or have a buy pending.")
    if len(open_tokens) >= rules.GUARD_MAX_OPEN:
        raise OrderError(f"At most {rules.GUARD_MAX_OPEN} stocks open at a time from signals.")
    if inst.industry:
        same = db.scalar(
            select(func.count())
            .select_from(Instrument)
            .where(Instrument.token.in_(open_tokens), Instrument.industry == inst.industry)
        )
        if (same or 0) >= rules.GUARD_MAX_PER_SECTOR:
            raise OrderError(
                f"Already {same} open in {inst.industry}; at most {rules.GUARD_MAX_PER_SECTOR}."
            )


def place(
    db: Session, user_id: int, inst: Instrument, req: OrderRequest, prices: Prices, now: int
) -> PaperOrder:
    req = _shape(req)
    _tradable(inst)
    if req.journal_entry_id is not None:
        entry = db.get(JournalEntry, req.journal_entry_id)
        if entry is None or entry.token != inst.token or entry.user_id not in (None, user_id):
            raise OrderError("That signal was not found.")
    if req.source in rules.GUARDED_SOURCES and req.side == "buy":
        guard(db, user_id, inst, now)
    first = paper.sync(db, user_id, prices, now, extra=(inst.token,))
    quote = first.quotes.get(inst.token) or _quote(prices, inst.token)
    pv = _evaluate(db, user_id, inst, req, quote, now)
    if pv.margin + pv.charges > pv.available:
        raise OrderError(
            f"Not enough funds: this order needs {_rs(pv.margin + pv.charges)}, "
            f"available {_rs(pv.available)}."
        )
    day, amo = clock.order_window(now)
    row = PaperOrder(
        user_id=user_id,
        token=inst.token,
        symbol=inst.symbol,
        side=req.side,
        product=req.product,
        kind=req.kind,
        role="ENTRY",
        qty=req.qty,
        price=req.price,
        trigger=req.trigger,
        target=req.target,
        stop=req.stop,
        ref_price=quote.ltp,
        status="OPEN",
        reason="",
        amo=amo,
        valid_day=day.day,
        active_from=max(now, day.open),
        source=req.source,
        journal_entry_id=req.journal_entry_id,
    )
    db.add(row)
    db.commit()
    paper.sync(db, user_id, prices, now)
    db.refresh(row)
    return row


def own(db: Session, user_id: int, order_id: int) -> PaperOrder:
    row = db.scalar(
        select(PaperOrder).where(PaperOrder.id == order_id, PaperOrder.user_id == user_id)
    )
    if row is None:
        raise LookupError
    return row


@dataclass(frozen=True)
class Changes:
    qty: int | None = None
    kind: Kind | None = None  # Market / Limit / SL / SL-M; None keeps it
    price: Decimal | None = None
    trigger: Decimal | None = None
    target: Decimal | None = None
    stop: Decimal | None = None
    clear_target: bool = False
    clear_stop: bool = False


def modify(
    db: Session,
    user_id: int,
    order_id: int,
    ch: Changes,
    inst: Instrument,
    prices: Prices,
    now: int,
) -> PaperOrder:
    row = own(db, user_id, order_id)
    if row.status not in LIVE or row.role == "SQUAREOFF":
        raise OrderError("Only pending orders can be changed.")
    leg = row.role in ("TARGET", "STOP")
    if leg and ch.qty is not None and ch.qty != row.qty:
        raise OrderError("A bracket leg always covers the whole position.")
    if leg and ch.kind is not None and ch.kind != row.kind:
        raise OrderError("A target or stop-loss keeps its order type.")
    target = None if ch.clear_target else (ch.target if ch.target is not None else row.target)
    stop = None if ch.clear_stop else (ch.stop if ch.stop is not None else row.stop)
    req = _shape(
        OrderRequest(
            side=row.side,  # type: ignore[arg-type]
            product=row.product,  # type: ignore[arg-type]
            kind=ch.kind or row.kind,  # type: ignore[arg-type]
            qty=ch.qty or row.qty,
            price=ch.price if ch.price is not None else row.price,
            trigger=ch.trigger if ch.trigger is not None else row.trigger,
            target=None if leg else target,
            stop=None if leg else stop,
        )
    )
    first = paper.sync(db, user_id, prices, now, extra=(row.token,))
    db.refresh(row)
    if row.status not in LIVE:
        raise OrderError("This order was just filled or closed.")
    quote = first.quotes.get(row.token) or _quote(prices, row.token)
    if leg:
        _check_prices(req, quote.ltp)
    else:
        pv = _evaluate(db, user_id, inst, req, quote, now, skip=row.id)
        if pv.margin + pv.charges > pv.available:
            raise OrderError(f"Not enough funds: available {_rs(pv.available)}.")
    row.kind, row.qty, row.price, row.trigger = req.kind, req.qty, req.price, req.trigger
    row.target, row.stop = req.target, req.stop
    row.updated_at = datetime.now(UTC)
    db.commit()
    paper.sync(db, user_id, prices, now)
    db.refresh(row)
    return row


def cancel(db: Session, user_id: int, order_id: int) -> PaperOrder:
    row = own(db, user_id, order_id)
    if row.status not in LIVE or row.role == "SQUAREOFF":
        raise OrderError("Only pending orders can be cancelled.")
    row.status, row.reason, row.updated_at = "CANCELLED", "Cancelled by you", datetime.now(UTC)
    db.commit()
    return row


def exit_position(
    db: Session, user_id: int, inst: Instrument, product: Product, prices: Prices, now: int
) -> PaperOrder:
    """Close a position at market (after hours: at the next open) and drop its bracket legs."""
    paper.sync(db, user_id, prices, now, extra=(inst.token,))
    acc = paper.account(db, user_id)
    book = paper.build_book(db, user_id, acc.opening, clock.ist_day(now))
    qty = book.qty(inst.token, product)
    if qty == 0:
        raise OrderError(f"No open {product} position in {inst.symbol}.")
    if product == "MIS":
        _check_window(OrderRequest("buy", "MIS", "MARKET", 1), now)
    stamp = datetime.now(UTC)
    for r in paper.live_orders(db, user_id):
        if r.token == inst.token and r.product == product and r.role in CLOSING_ROLES:
            r.status, r.reason, r.updated_at = "CANCELLED", "Position exited", stamp
    day, amo = clock.order_window(now)
    row = PaperOrder(
        user_id=user_id,
        token=inst.token,
        symbol=inst.symbol,
        side="sell" if qty > 0 else "buy",
        product=product,
        kind="MARKET",
        role="EXIT",
        qty=abs(qty),
        ref_price=_quote(prices, inst.token).ltp,
        status="OPEN",
        reason="",
        amo=amo,
        valid_day=day.day,
        active_from=max(now, day.open),
        source="manual",
    )
    db.add(row)
    db.commit()
    paper.sync(db, user_id, prices, now)
    db.refresh(row)
    return row
