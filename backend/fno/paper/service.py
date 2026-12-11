"""F&O paper wallet: load orders and fills, run the engine, save the results.

`sync` is the single entry point for fills. The page calls it when it opens, when a live tick
reaches a pending order's level, after placing an order and once a minute while something is
pending; the after-close job calls it once more. Each run applies the live quote at once, and
when more than REPLAY_S passed since the last replay it first replays the finished 1-minute
candles since then, so a level touched between two runs still fills, at the price it would have.
"""

import json
from dataclasses import asdict, dataclass
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import cast

from sqlalchemy import Select, delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from backend.db.models import FnoPaperAccount, FnoPaperFill, FnoPaperOrder
from backend.fno.paper import engine, ledger
from backend.fno.paper.charges import option_charges
from backend.fno.paper.prices import FnoPrices, OptionQuote
from backend.fno.paper.types import (
    LIVE,
    PRODUCTS,
    Contract,
    ContractBook,
    Fill,
    Opt,
    Order,
    Product,
    Px,
    Role,
    Side,
)
from backend.paper import clock
from backend.reference import fno as rules
from backend.services import holidays
from backend.services.paper_prices import CATCH_UP_S

REPLAY_S = 75  # replay finished 1-minute candles when the last replay is older than this
ORDER_KEEP_DAYS = 90  # cancelled / rejected orders (no fills); fills are kept for good

Row = FnoPaperOrder | FnoPaperFill


def now_ts() -> int:
    return int(datetime.now(UTC).timestamp())


def view_day(now: int) -> date:
    """The trading day the page reports: today once its session has opened, otherwise the
    last session (so after midnight, at weekends and before 09:15 Friday's trades still
    show until Monday's open)."""
    d = clock.ist_day(now)
    if holidays.is_trading_day(d) and now >= clock.session(d).open:
        return d
    return holidays.previous_trading_day(d)


def minute_floor(ts: int) -> int:
    return ts - ts % 60


def account(db: Session, user_id: int) -> FnoPaperAccount:
    acc = db.get(FnoPaperAccount, user_id)
    if acc is None:
        acc = FnoPaperAccount(user_id=user_id, opening=rules.OPENING_BALANCE, resets=0)
        db.add(acc)
        db.flush()
    return acc


def lock_query(user_id: int) -> Select[FnoPaperAccount]:
    return (
        select(FnoPaperAccount)
        .where(FnoPaperAccount.user_id == user_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )


def lock(db: Session, user_id: int) -> FnoPaperAccount:
    """Hold this user's wallet until the transaction ends: a second request of the same user
    (a double tap, another tab, the after-close job) waits here, then sees what the first
    one saved, so an order can never fill twice."""
    q = lock_query(user_id)
    acc = db.scalars(q).first()
    if acc is None:
        try:
            account(db, user_id)
            db.commit()
        except IntegrityError:  # the other request created it first
            db.rollback()
        acc = db.scalars(q).one()
    return acc


def contract_of(row: Row) -> Contract:
    return Contract(row.token, row.symbol, cast(Opt, row.opt), row.strike, row.expiry, row.lot_size)


def live_orders(db: Session, user_id: int) -> list[FnoPaperOrder]:
    return list(
        db.scalars(
            select(FnoPaperOrder)
            .where(FnoPaperOrder.user_id == user_id, FnoPaperOrder.status.in_(LIVE))
            .order_by(FnoPaperOrder.id)
        )
    )


def fills(db: Session, user_id: int) -> list[FnoPaperFill]:
    return list(
        db.scalars(
            select(FnoPaperFill)
            .where(FnoPaperFill.user_id == user_id)
            .order_by(FnoPaperFill.ts, FnoPaperFill.id)
        )
    )


def ledger_fills(rows: list[FnoPaperFill]) -> list[ledger.LedgerFill]:
    return [
        ledger.LedgerFill(
            contract_of(f),
            cast(Product, f.product),
            cast(Side, f.side),
            f.qty,
            f.price,
            f.day,
            f.charges,
            cast(Role, f.role),
        )
        for f in rows
    ]


def build_book(db: Session, user_id: int, opening: Decimal, today: date) -> ledger.Book:
    rows = ledger_fills(fills(db, user_id))
    return ledger.build(rows, opening, rules.SELL_MARGIN_PCT.at(today), today)


def to_engine(row: FnoPaperOrder) -> Order:
    return Order(
        token=row.token,
        side=cast(Side, row.side),
        product=cast(Product, row.product),
        kind=row.kind,  # type: ignore[arg-type]
        qty=row.qty,
        price=row.price,
        trigger=row.trigger,
        role=cast(Role, row.role),
        status=row.status,  # type: ignore[arg-type]
        active_from=row.active_from,
        valid_day=row.valid_day,
        target=row.target,
        stop=row.stop,
        trail=row.trail,
        id=row.id,
    )


def blocked(rows: list[FnoPaperOrder], book: ledger.Book, skip: int | None = None) -> Decimal:
    """Money set aside for pending orders (only the parts that open or add to a position)."""
    total = Decimal(0)
    for r in rows:
        if r.id == skip:
            continue
        o = to_engine(r)
        price = r.price or r.trigger or r.ref_price
        held = book.qty(r.token, o.product)
        total += ledger.order_money(o, contract_of(r), held, price, book.sell_margin_pct)
    return total


def reset_allowed(book: ledger.Book, pending: int, one_lot: Decimal) -> str | None:
    """None when the wallet may start again, else why not (owner's rule: only when nothing is
    open and the cash cannot buy even one lot)."""
    if book.open_positions or pending:
        return "Close your positions and cancel pending orders first."
    if book.cash >= one_lot:
        return "Reset opens only when the cash cannot buy even one lot."
    return None


def reset(db: Session, user_id: int) -> FnoPaperAccount:
    acc = lock(db, user_id)
    db.execute(delete(FnoPaperFill).where(FnoPaperFill.user_id == user_id))
    db.execute(
        delete(FnoPaperOrder).where(
            FnoPaperOrder.user_id == user_id, FnoPaperOrder.parent_id.is_not(None)
        )
    )
    db.execute(delete(FnoPaperOrder).where(FnoPaperOrder.user_id == user_id))
    acc.opening = rules.OPENING_BALANCE
    acc.checked_until = None
    acc.resets += 1
    acc.reset_at = datetime.now(UTC)
    db.commit()
    return acc


def purge_orders(db: Session, today: date) -> int:
    """Retention: drop cancelled and rejected orders older than ORDER_KEEP_DAYS."""
    cutoff = datetime.combine(today, datetime.min.time(), UTC) - timedelta(days=ORDER_KEEP_DAYS)
    res = db.execute(
        delete(FnoPaperOrder).where(
            FnoPaperOrder.status.in_(("CANCELLED", "REJECTED")),
            FnoPaperOrder.updated_at < cutoff,
            ~FnoPaperOrder.id.in_(select(FnoPaperFill.order_id)),
        )
    )
    return int(getattr(res, "rowcount", 0) or 0)


def reconcile_check(db: Session, user_id: int, today: date) -> list[str]:
    rows = ledger_fills(fills(db, user_id))
    book = ledger.build(rows, account(db, user_id).opening, rules.SELL_MARGIN_PCT.at(today), today)
    return ledger.check(rows, book)


@dataclass(frozen=True)
class SyncResult:
    quotes: dict[str, OptionQuote]
    fills: list[FnoPaperFill]
    replayed: bool


def _new_row(
    user_id: int, c: Contract, o: Order, parent: FnoPaperOrder | None, ref: Decimal
) -> FnoPaperOrder:
    stamp = datetime.now(UTC)
    return FnoPaperOrder(
        user_id=user_id,
        token=c.token,
        symbol=c.symbol,
        opt=c.opt,
        strike=c.strike,
        expiry=c.expiry,
        lot_size=c.lot_size,
        side=o.side,
        product=o.product,
        kind=o.kind,
        role=o.role,
        qty=o.qty,
        price=o.price,
        trigger=o.trigger,
        trail=o.trail,
        ref_price=o.price or o.trigger or ref,
        status=o.status,
        reason=o.reason[:120],
        parent_id=parent.id if parent else None,
        valid_day=o.valid_day,
        active_from=o.active_from,
        fill_price=o.fill_price,
        fill_ts=o.fill_ts,
        source="system",
        placed_at=stamp,
        updated_at=stamp,
    )


def _save(
    db: Session, user_id: int, books: list[ContractBook], rows: dict[int, FnoPaperOrder]
) -> list[FnoPaperFill]:
    now = datetime.now(UTC)
    saved: dict[int, FnoPaperOrder] = {}  # id(engine order) -> row
    for book in books:
        for o in book.orders:
            if o.id is not None:
                row = rows[o.id]
                if o.changed:
                    row.status, row.reason, row.qty = o.status, o.reason[:120], o.qty
                    row.trigger = o.trigger
                    row.fill_price, row.fill_ts, row.updated_at = o.fill_price, o.fill_ts, now
                saved[id(o)] = row
                continue
            parent = saved.get(id(o.parent)) if o.parent is not None else None
            row = _new_row(user_id, book.contract, o, parent, book.last or Decimal(0))
            db.add(row)
            db.flush()
            saved[id(o)] = row
    out: list[FnoPaperFill] = []
    for book in books:
        out.extend(_save_fill(db, user_id, f, saved[id(f.order)]) for f in book.fills)
    return out


def _save_fill(db: Session, user_id: int, f: Fill, row: FnoPaperOrder) -> FnoPaperFill:
    day = clock.ist_day(f.ts)
    ch = option_charges(f.order.side, f.qty, f.price, day, f.order.role)
    fill = FnoPaperFill(
        user_id=user_id,
        order_id=row.id,
        token=row.token,
        symbol=row.symbol,
        opt=row.opt,
        strike=row.strike,
        expiry=row.expiry,
        lot_size=row.lot_size,
        side=row.side,
        product=row.product,
        role=row.role,
        qty=f.qty,
        price=f.price,
        ts=f.ts,
        day=day,
        charges=ch.total,
        charges_detail=json.dumps({k: str(v) for k, v in asdict(ch).items()}),
    )
    db.add(fill)
    return fill


def _contracts(rows: list[FnoPaperOrder], book: ledger.Book) -> dict[str, Contract]:
    out = {r.token: contract_of(r) for r in rows}
    out.update({p.contract.token: p.contract for p in book.open_positions})
    return out


def sync(
    db: Session,
    user_id: int,
    prices: FnoPrices,
    now: int,
    extra: tuple[str, ...] = (),
    commit: bool = True,
) -> SyncResult:
    """Apply every price since the last check to this user's live orders and positions.
    With commit=False the wallet stays locked for the caller's next change."""
    acc = lock(db, user_id)
    start = max(acc.checked_until or now, now - CATCH_UP_S)
    today = clock.ist_day(now)
    book = build_book(db, user_id, acc.opening, today)
    rows = {r.id: r for r in live_orders(db, user_id)}
    contracts = _contracts(list(rows.values()), book)
    held = {p.contract.token for p in book.open_positions}
    mis = {p.contract.token for p in book.open_positions if p.product == "MIS"}
    expiring = {p.contract.token for p in book.open_positions if p.contract.expiry <= today}
    active = {r.token for r in rows.values()} | mis | expiring
    tokens = sorted(
        (held | active | set(extra)) - {t for t in expiring if contracts[t].expiry < today}
    )
    quotes = prices.quotes(tokens) if tokens else {}

    done_to = minute_floor(now)  # the last finished minute ends here
    replay = done_to - start > REPLAY_S and clock.session_minutes(start, done_to)
    open_now = clock.is_open(now)
    books: list[ContractBook] = []
    for token in sorted(active):
        c = contracts[token]
        q = quotes.get(token)
        # Angel serves nothing for an expired contract
        bars: list[Px] = (
            prices.minutes(token, start, done_to) if replay and c.expiry >= today else []
        )
        if q is not None and open_now:
            bars.append(q.px(now))
        cb = ContractBook(
            c,
            [to_engine(r) for r in rows.values() if r.token == token],
            {p: book.qty(token, p) for p in PRODUCTS},
            last=q.ltp if q is not None else None,
        )
        if clock.session(c.expiry).close <= start:
            engine.settle_late(cb, prices.spot_close)
        else:
            engine.advance(cb, bars, start, now, rules.SLIPPAGE, prices.spot_close)
        books.append(cb)

    new_fills = _save(db, user_id, books, rows)
    db.flush()
    # the live quote does not move the mark: minutes after it are still replayed next time
    if replay or acc.checked_until is None or not clock.session_minutes(start, now):
        acc.checked_until = done_to if clock.session_minutes(start, now) else now
    if commit:
        db.commit()
    return SyncResult(quotes, new_fills, replay)
