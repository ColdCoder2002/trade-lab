"""Paper trading wallet: load orders and fills, run the matching engine, save the results.

`sync` is the single entry point for fills. While the app is open it runs every few seconds
with a live tick; after a gap (app closed, or the nightly reconciliation) it first replays
the missed 1-minute candles, so fills do not depend on whether anyone was watching.
"""

import json
from dataclasses import asdict, dataclass
from datetime import UTC, date, datetime
from decimal import Decimal
from typing import cast

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from backend.analytics.backtest.charges import order_charges
from backend.db.models import PaperAccount, PaperFill, PaperOrder
from backend.paper import clock, engine, ledger
from backend.paper.types import LIVE, Fill, Order, Product, Px, Side, TokenBook
from backend.reference import paper as rules
from backend.reference.brokers import PROFILES, BrokerProfile
from backend.services import broker_profiles
from backend.services.paper_prices import CATCH_UP_S, LiveQuote, Prices

GAP_S = 15  # longer than this without a check = replay 1-minute candles


def now_ts() -> int:
    return int(datetime.now(UTC).timestamp())


def account(db: Session, user_id: int) -> PaperAccount:
    acc = db.get(PaperAccount, user_id)
    if acc is None:
        acc = PaperAccount(
            user_id=user_id, opening=rules.OPENING_BALANCE, broker=rules.DEFAULT_BROKER, resets=0
        )
        db.add(acc)
        db.flush()
    return acc


def reset(db: Session, user_id: int) -> PaperAccount:
    """Start again with a fresh wallet: every order and trade of this user is removed."""
    acc = account(db, user_id)
    db.execute(delete(PaperFill).where(PaperFill.user_id == user_id))
    db.execute(
        delete(PaperOrder).where(PaperOrder.user_id == user_id, PaperOrder.parent_id.is_not(None))
    )
    db.execute(delete(PaperOrder).where(PaperOrder.user_id == user_id))
    acc.opening = rules.OPENING_BALANCE
    acc.checked_until = None
    acc.resets += 1
    acc.reset_at = datetime.now(UTC)
    db.commit()
    return acc


def profile(db: Session, acc: PaperAccount) -> BrokerProfile:
    found = broker_profiles.resolve(db, acc.user_id, acc.broker)
    return found if isinstance(found, BrokerProfile) else PROFILES[found]


def live_orders(db: Session, user_id: int) -> list[PaperOrder]:
    return list(
        db.scalars(
            select(PaperOrder)
            .where(PaperOrder.user_id == user_id, PaperOrder.status.in_(LIVE))
            .order_by(PaperOrder.id)
        )
    )


def fills(db: Session, user_id: int) -> list[PaperFill]:
    return list(
        db.scalars(
            select(PaperFill)
            .where(PaperFill.user_id == user_id)
            .order_by(PaperFill.ts, PaperFill.id)
        )
    )


def build_book(db: Session, user_id: int, opening: Decimal, today: date) -> ledger.Book:
    rows = (
        ledger.LedgerFill(
            f.token,
            f.symbol,
            cast(Product, f.product),
            cast(Side, f.side),
            f.qty,
            f.price,
            f.day,
            f.charges,
        )
        for f in fills(db, user_id)
    )
    return ledger.build(rows, opening, rules.MIS_LEVERAGE.at(today), today)


def to_engine(row: PaperOrder) -> Order:
    return Order(
        token=row.token,
        side=row.side,  # type: ignore[arg-type]
        product=row.product,  # type: ignore[arg-type]
        kind=row.kind,  # type: ignore[arg-type]
        qty=row.qty,
        price=row.price,
        trigger=row.trigger,
        role=row.role,  # type: ignore[arg-type]
        status=row.status,  # type: ignore[arg-type]
        active_from=row.active_from,
        valid_day=row.valid_day,
        target=row.target,
        stop=row.stop,
        id=row.id,
    )


def blocked(rows: list[PaperOrder], book: ledger.Book, skip: int | None = None) -> Decimal:
    """Money set aside for pending orders (only parts that open or add to a position)."""
    total = Decimal(0)
    for r in rows:
        if r.id == skip:
            continue
        o = to_engine(r)
        price = r.price or r.trigger or r.ref_price
        total += ledger.order_margin(o, book.qty(r.token, o.product), price, book.leverage)
    return total


@dataclass(frozen=True)
class SyncResult:
    quotes: dict[str, LiveQuote]
    fills: list[PaperFill]
    replayed: bool


def _save(
    db: Session,
    user_id: int,
    books: list[TokenBook],
    rows: dict[int, PaperOrder],
    symbols: dict[str, str],
    prof: BrokerProfile,
) -> list[PaperFill]:
    now = datetime.now(UTC)
    saved: dict[int, PaperOrder] = {}  # id(engine order) -> row
    for book in books:
        parents: dict[int, Order] = {}
        for o in book.orders:
            if o.parent is not None:
                parents[id(o)] = o.parent
        for o in book.orders:
            if o.id is not None:
                row = rows[o.id]
                if o.changed:
                    row.status, row.reason, row.qty = o.status, o.reason[:120], o.qty
                    row.fill_price, row.fill_ts, row.updated_at = o.fill_price, o.fill_ts, now
                saved[id(o)] = row
                continue
            parent = parents.get(id(o))
            parent_row = saved.get(id(parent)) if parent is not None else None
            row = PaperOrder(
                user_id=user_id,
                token=o.token,
                symbol=symbols.get(o.token, o.token),
                side=o.side,
                product=o.product,
                kind=o.kind,
                role=o.role,
                qty=o.qty,
                price=o.price,
                trigger=o.trigger,
                ref_price=o.price or o.trigger or book.last or Decimal(0),
                status=o.status,
                reason=o.reason[:120],
                parent_id=parent_row.id if parent_row else None,
                amo=False,
                valid_day=o.valid_day,
                active_from=o.active_from,
                fill_price=o.fill_price,
                fill_ts=o.fill_ts,
                source=parent_row.source if parent_row else "system",
                journal_entry_id=parent_row.journal_entry_id if parent_row else None,
                placed_at=now,
                updated_at=now,
            )
            db.add(row)
            db.flush()
            saved[id(o)] = row
    out: list[PaperFill] = []
    for book in books:
        out.extend(_save_fill(db, user_id, f, saved[id(f.order)], prof) for f in book.fills)
    return out


def _save_fill(
    db: Session, user_id: int, f: Fill, row: PaperOrder, prof: BrokerProfile
) -> PaperFill:
    day = clock.ist_day(f.ts)
    ch = order_charges(prof, f.order.product, f.order.side, f.qty, f.price, day)
    fill = PaperFill(
        user_id=user_id,
        order_id=row.id,
        token=row.token,
        symbol=row.symbol,
        side=row.side,
        product=row.product,
        qty=f.qty,
        price=f.price,
        ts=f.ts,
        day=day,
        charges=ch.total,
        charges_detail=json.dumps({k: str(v) for k, v in asdict(ch).items()}),
    )
    db.add(fill)
    return fill


def sync(
    db: Session, user_id: int, prices: Prices, now: int, extra: tuple[str, ...] = ()
) -> SyncResult:
    """Apply every price since the last check to this user's live orders and positions."""
    acc = account(db, user_id)
    start = max(acc.checked_until or now, now - CATCH_UP_S)
    today = clock.ist_day(now)
    book = build_book(db, user_id, acc.opening, today)
    rows = {r.id: r for r in live_orders(db, user_id)}
    symbols = {r.token: r.symbol for r in rows.values()}
    symbols.update({tok: p.symbol for (tok, _), p in book.positions.items()})
    active = {r.token for r in rows.values()}
    active |= {tok for (tok, prod), p in book.positions.items() if prod == "MIS" and p.qty}
    held = {tok for (tok, _), p in book.positions.items() if p.qty}
    tokens = sorted(active | held | set(extra))
    quotes = prices.quotes(tokens) if tokens else {}

    replay = now - start > GAP_S and clock.session_minutes(start, now)
    books: list[TokenBook] = []
    for token in sorted(active):
        q = quotes.get(token)
        bars: list[Px] = prices.minutes(token, start, now) if replay else []
        if q is not None and clock.is_open(now):
            bars.append(Px.tick(now, q.ltp, q.bid, q.ask))
        tb = TokenBook(
            token,
            [to_engine(r) for r in rows.values() if r.token == token],
            {"CNC": book.qty(token, "CNC"), "MIS": book.qty(token, "MIS")},
            last=q.ltp if q is not None else None,
        )
        engine.advance(tb, bars, start, now, rules.SLIPPAGE)
        books.append(tb)

    new_fills = _save(db, user_id, books, rows, symbols, profile(db, acc))
    acc.checked_until = now
    db.commit()
    return SyncResult(quotes, new_fills, replay)
