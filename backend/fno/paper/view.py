"""What the F&O page shows: wallet, today's P&L, positions with their exits, orders, and the
fills of the last few sessions for the B / S marks on the charts."""

from datetime import UTC, date, datetime
from decimal import Decimal

from pydantic import BaseModel
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from backend.db.models import FnoPaperOrder
from backend.fno.paper import ledger, service
from backend.fno.paper.prices import OptionQuote
from backend.fno.paper.types import LIVE
from backend.paper import clock
from backend.reference import fno as rules

MARK_DAYS = 7  # B / S marks: fills of the last week (charts show 3-5 sessions)
ZERO = Decimal(0)


class WalletOut(BaseModel):
    opening: Decimal
    cash: Decimal  # free to use (after pending orders)
    premium_held: Decimal
    margin_held: Decimal
    blocked: Decimal  # set aside for pending orders
    realized: Decimal  # all time, before charges
    charges: Decimal  # all time
    resets: int


class TodayOut(BaseModel):
    realized: Decimal  # before charges
    charges: Decimal
    trades: int  # closing fills today
    wins: int  # of those, in profit
    stops: int  # stop-loss exits today


class PositionOut(BaseModel):
    token: str
    symbol: str
    opt: str
    strike: Decimal
    expiry: date
    lot_size: int
    product: str
    qty: int  # negative = short; 0 = closed today
    avg: Decimal | None
    ltp: Decimal | None
    realized_today: Decimal
    charges_today: Decimal
    stop: Decimal | None  # the live stop-loss (moves with a trailing stop)
    target: Decimal | None
    trail: Decimal | None
    opened_ts: int | None


class OrderOut(BaseModel):
    id: int
    token: str
    symbol: str
    opt: str
    strike: Decimal
    expiry: date
    side: str
    product: str
    kind: str
    role: str
    qty: int
    lot_size: int
    price: Decimal | None
    trigger: Decimal | None
    target: Decimal | None
    stop: Decimal | None
    trail: Decimal | None
    status: str
    reason: str
    fill_price: Decimal | None
    fill_ts: int | None
    placed_ts: int
    parent_id: int | None


class MarkOut(BaseModel):
    token: str
    opt: str
    strike: Decimal
    side: str
    role: str
    qty: int
    price: Decimal
    ts: int


class SnapshotOut(BaseModel):
    wallet: WalletOut
    today: TodayOut
    positions: list[PositionOut]
    orders: list[OrderOut]
    marks: list[MarkOut]
    market_open: bool
    server_ts: int


def order_out(r: FnoPaperOrder) -> OrderOut:
    return OrderOut(
        id=r.id,
        token=r.token,
        symbol=r.symbol,
        opt=r.opt,
        strike=r.strike,
        expiry=r.expiry,
        side=r.side,
        product=r.product,
        kind=r.kind,
        role=r.role,
        qty=r.qty,
        lot_size=r.lot_size,
        price=r.price,
        trigger=r.trigger,
        target=r.target,
        stop=r.stop,
        trail=r.trail,
        status=r.status,
        reason=r.reason,
        fill_price=r.fill_price,
        fill_ts=r.fill_ts,
        placed_ts=int(r.placed_at.timestamp()),
        parent_id=r.parent_id,
    )


def _positions(
    book: ledger.Book,
    live: list[FnoPaperOrder],
    quotes: dict[str, OptionQuote],
    opened: dict[tuple[str, str], int],
) -> list[PositionOut]:
    out: list[PositionOut] = []
    for (token, product), p in book.positions.items():
        if not p.qty and not p.charges_today:
            continue  # closed before today
        legs = [r for r in live if r.token == token and r.product == product]
        stop = next((r for r in legs if r.role == "STOP"), None)
        target = next((r for r in legs if r.role == "TARGET"), None)
        q = quotes.get(token)
        out.append(
            PositionOut(
                token=token,
                symbol=p.contract.symbol,
                opt=p.contract.opt,
                strike=p.contract.strike,
                expiry=p.contract.expiry,
                lot_size=p.contract.lot_size,
                product=product,
                qty=p.qty,
                avg=p.avg,
                ltp=q.ltp if q else None,
                realized_today=p.realized_today,
                charges_today=p.charges_today,
                stop=stop.trigger if stop else None,
                target=target.price if target else None,
                trail=stop.trail if stop else None,
                opened_ts=opened.get((token, product)) if p.qty else None,
            )
        )
    out.sort(key=lambda x: (x.qty == 0, -(x.opened_ts or 0)))
    return out


def snapshot(db: Session, user_id: int, quotes: dict[str, OptionQuote], now: int) -> SnapshotOut:
    acc = service.account(db, user_id)
    today = clock.ist_day(now)
    all_fills = service.fills(db, user_id)
    book = ledger.build(
        service.ledger_fills(all_fills), acc.opening, rules.SELL_MARGIN_PCT.at(today), today
    )
    live = service.live_orders(db, user_id)
    blocked = service.blocked(live, book)
    start = datetime.combine(today, datetime.min.time(), clock.IST).astimezone(UTC)
    shown = db.scalars(
        select(FnoPaperOrder)
        .where(
            FnoPaperOrder.user_id == user_id,
            or_(FnoPaperOrder.status.in_(LIVE), FnoPaperOrder.updated_at >= start),
        )
        .order_by(FnoPaperOrder.id.desc())
    )
    opened: dict[tuple[str, str], int] = {}  # when each position last opened from flat
    running: dict[tuple[str, str], int] = {}
    for f in all_fills:
        key = (f.token, f.product)
        was = running.get(key, 0)
        running[key] = was + (f.qty if f.side == "buy" else -f.qty)
        if was == 0 and running[key]:
            opened[key] = f.ts
    positions = book.positions.values()
    since = now - MARK_DAYS * 86400
    return SnapshotOut(
        wallet=WalletOut(
            opening=acc.opening,
            cash=book.cash - blocked,
            premium_held=book.premium_held,
            margin_held=book.margin_held,
            blocked=blocked,
            realized=book.realized,
            charges=book.charges,
            resets=acc.resets,
        ),
        today=TodayOut(
            realized=sum((p.realized_today for p in positions), ZERO),
            charges=sum((p.charges_today for p in positions), ZERO),
            trades=sum(len(p.closes_today) for p in positions),
            wins=sum(1 for p in positions for x in p.closes_today if x > 0),
            stops=sum(p.stops_today for p in positions),
        ),
        positions=_positions(book, live, quotes, opened),
        orders=[order_out(r) for r in shown if r.role != "SETTLE" or r.status == "FILLED"],
        marks=[
            MarkOut(
                token=f.token,
                opt=f.opt,
                strike=f.strike,
                side=f.side,
                role=f.role,
                qty=f.qty,
                price=f.price,
                ts=f.ts,
            )
            for f in all_fills
            if f.ts >= since
        ],
        market_open=clock.is_open(now),
        server_ts=now,
    )
