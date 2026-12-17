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

from sqlalchemy import Select, delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from backend.db.models import FnoAccountCols, FnoFillCols, FnoOrderCols, FnoSimAccount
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
from backend.fno.paper.wallet import PAPER, Wallet
from backend.integrations.angel import RateLimitedError
from backend.paper import clock
from backend.reference import fno as rules
from backend.services import holidays
from backend.services.paper_prices import CATCH_UP_S

REPLAY_S = 75  # replay finished 1-minute candles when the last replay is older than this
ORDER_KEEP_DAYS = 90  # cancelled / rejected orders (no fills); fills are kept for good

Row = FnoOrderCols | FnoFillCols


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


def account(db: Session, user_id: int, w: Wallet = PAPER) -> FnoAccountCols:
    acc = db.get(w.account, user_id)
    if acc is None:
        acc = w.account(user_id=user_id, opening=w.opening, resets=0)
        db.add(acc)
        db.flush()
    return acc


def lock_query(user_id: int, w: Wallet = PAPER) -> Select[FnoAccountCols]:
    return (
        select(w.account)
        .where(w.account.user_id == user_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )


def lock(db: Session, user_id: int, w: Wallet = PAPER) -> FnoAccountCols:
    """Hold this user's wallet until the transaction ends: a second request of the same user
    (a double tap, another tab, the after-close job) waits here, then sees what the first
    one saved, so an order can never fill twice."""
    q = lock_query(user_id, w)
    acc = db.scalars(q).first()
    if acc is None:
        try:
            account(db, user_id, w)
            db.commit()
        except IntegrityError:  # the other request created it first
            db.rollback()
        acc = db.scalars(q).one()
    return acc


def contract_of(row: Row) -> Contract:
    return Contract(row.token, row.symbol, cast(Opt, row.opt), row.strike, row.expiry, row.lot_size)


def live_orders(db: Session, user_id: int, w: Wallet = PAPER) -> list[FnoOrderCols]:
    return list(
        db.scalars(
            select(w.order)
            .where(w.order.user_id == user_id, w.order.status.in_(LIVE))
            .order_by(w.order.id)
        )
    )


# fills already read, per wallet and user: a fill is never changed, only added or (on a reset)
# deleted, so each poll downloads only the new ones (Supabase counts every byte sent out)
_FILLS: dict[tuple[str, int], list[FnoFillCols]] = {}


def _fill_key(f: FnoFillCols, sim: bool) -> tuple[int, ...]:
    # the simulator may replay an earlier day after a later one: keep the order they happened in
    return (f.id,) if sim else (f.ts, f.id)


def fills(db: Session, user_id: int, w: Wallet = PAPER) -> list[FnoFillCols]:
    key = ("sim" if w.sim else "paper", user_id)
    count, last = db.execute(
        select(func.count(w.fill.id), func.max(w.fill.id)).where(w.fill.user_id == user_id)
    ).one()
    held = _FILLS.get(key, [])
    held_last = max((f.id for f in held), default=0)
    if held and len(held) == count and held_last == last:
        return list(held)
    q = select(w.fill).where(w.fill.user_id == user_id)
    if held and held_last <= (last or 0):
        new = list(db.scalars(q.where(w.fill.id > held_last)))
        if len(held) + len(new) == count:
            rows = sorted([*held, *new], key=lambda f: _fill_key(f, w.sim))
            _FILLS[key] = rows
            return list(rows)
    rows = sorted(db.scalars(q), key=lambda f: _fill_key(f, w.sim))
    _FILLS[key] = rows
    return list(rows)


def forget_fills(user_id: int | None = None) -> None:
    for key in [k for k in _FILLS if user_id is None or k[1] == user_id]:
        del _FILLS[key]


def run_from(db: Session, user_id: int, w: Wallet = PAPER) -> int | None:
    """Simulator: the first fill id of the run in progress (None for the paper wallet)."""
    return cast(FnoSimAccount, account(db, user_id, w)).fill_from if w.sim else None


def ledger_fills(rows: list[FnoFillCols], fresh_from: int | None = None) -> list[ledger.LedgerFill]:
    """`fresh_from`: fills before this id belong to earlier simulator runs, never to today."""
    return [
        ledger.LedgerFill(
            contract_of(f),
            cast(Product, f.product),
            cast(Side, f.side),
            f.qty,
            f.price,
            f.day if fresh_from is None or f.id >= fresh_from else date.min,
            f.charges,
            cast(Role, f.role),
        )
        for f in rows
    ]


def build_book(
    db: Session, user_id: int, opening: Decimal, today: date, w: Wallet = PAPER
) -> ledger.Book:
    rows = ledger_fills(fills(db, user_id, w), run_from(db, user_id, w))
    return ledger.build(rows, opening, rules.SELL_MARGIN_PCT.at(today), today)


def to_engine(row: FnoOrderCols) -> Order:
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


def blocked(rows: list[FnoOrderCols], book: ledger.Book, skip: int | None = None) -> Decimal:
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


def reset(db: Session, user_id: int, w: Wallet) -> FnoAccountCols:
    """Simulator only: the paper wallet never resets (owner, 2026-12-15)."""
    if not w.sim:
        raise ValueError("the paper wallet has no reset")
    acc = lock(db, user_id, w)
    db.execute(delete(w.fill).where(w.fill.user_id == user_id))
    forget_fills(user_id)
    db.execute(delete(w.order).where(w.order.user_id == user_id, w.order.parent_id.is_not(None)))
    db.execute(delete(w.order).where(w.order.user_id == user_id))
    acc.opening = w.opening
    acc.checked_until = None
    acc.resets += 1
    acc.reset_at = datetime.now(UTC)
    db.commit()
    return acc


def purge_orders(db: Session, today: date, w: Wallet = PAPER) -> int:
    """Retention: drop cancelled and rejected orders older than ORDER_KEEP_DAYS."""
    cutoff = datetime.combine(today, datetime.min.time(), UTC) - timedelta(days=ORDER_KEEP_DAYS)
    res = db.execute(
        delete(w.order).where(
            w.order.status.in_(("CANCELLED", "REJECTED")),
            w.order.updated_at < cutoff,
            ~w.order.id.in_(select(w.fill.order_id)),
        )
    )
    return int(getattr(res, "rowcount", 0) or 0)


def reconcile_check(db: Session, user_id: int, today: date, w: Wallet = PAPER) -> list[str]:
    rows = ledger_fills(fills(db, user_id, w), run_from(db, user_id, w))
    opening = account(db, user_id, w).opening
    book = ledger.build(rows, opening, rules.SELL_MARGIN_PCT.at(today), today)
    return ledger.check(rows, book)


@dataclass(frozen=True)
class SyncResult:
    quotes: dict[str, OptionQuote]
    fills: list[FnoFillCols]
    replayed: bool


def _new_row(
    w: Wallet,
    user_id: int,
    c: Contract,
    o: Order,
    parent: FnoOrderCols | None,
    ref: Decimal,
    stamp: datetime,
) -> FnoOrderCols:
    return w.order(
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
    db: Session,
    user_id: int,
    books: list[ContractBook],
    rows: dict[int, FnoOrderCols],
    w: Wallet,
    stamp: datetime,
) -> list[FnoFillCols]:
    saved: dict[int, FnoOrderCols] = {}  # id(engine order) -> row
    for book in books:
        for o in book.orders:
            if o.id is not None:
                row = rows[o.id]
                if o.changed:
                    row.status, row.reason, row.qty = o.status, o.reason[:120], o.qty
                    row.trigger = o.trigger
                    row.fill_price, row.fill_ts, row.updated_at = o.fill_price, o.fill_ts, stamp
                saved[id(o)] = row
                continue
            parent = saved.get(id(o.parent)) if o.parent is not None else None
            row = _new_row(w, user_id, book.contract, o, parent, book.last or Decimal(0), stamp)
            db.add(row)
            db.flush()
            saved[id(o)] = row
    out: list[FnoFillCols] = []
    for book in books:
        out.extend(_save_fill(db, user_id, f, saved[id(f.order)], w) for f in book.fills)
    return out


def _save_fill(db: Session, user_id: int, f: Fill, row: FnoOrderCols, w: Wallet) -> FnoFillCols:
    day = clock.ist_day(f.ts)
    ch = option_charges(f.order.side, f.qty, f.price, day, f.order.role)
    fill = w.fill(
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


def _contracts(rows: list[FnoOrderCols], book: ledger.Book) -> dict[str, Contract]:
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
    w: Wallet = PAPER,
) -> SyncResult:
    """Apply every price since the last check to this user's live orders and positions.
    With commit=False the wallet stays locked for the caller's next change."""
    acc = lock(db, user_id, w)
    start = max(acc.checked_until or now, now - CATCH_UP_S)
    today = clock.ist_day(now)
    book = build_book(db, user_id, acc.opening, today, w)
    rows = {r.id: r for r in live_orders(db, user_id, w)}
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
    minutes: dict[str, list[Px]] = {}
    if replay:
        try:  # Angel serves nothing for an expired contract
            minutes = {
                t: prices.minutes(t, start, done_to)
                for t in sorted(active)
                if contracts[t].expiry >= today
            }
        except RateLimitedError:
            # Angel busy: the live quote only, and the mark stays, so the next sync replays
            minutes, replay = {}, False
    books: list[ContractBook] = []
    for token in sorted(active):
        c = contracts[token]
        q = quotes.get(token)
        bars = list(minutes.get(token, []))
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

    new_fills = _save(db, user_id, books, rows, w, w.stamp(now))
    db.flush()
    # the live quote does not move the mark: minutes after it are still replayed next time
    if replay or acc.checked_until is None or not clock.session_minutes(start, now):
        acc.checked_until = done_to if clock.session_minutes(start, now) else now
    if commit:
        db.commit()
    return SyncResult(quotes, new_fills, replay)
