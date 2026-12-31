"""What the F&O page shows: wallet, today's P&L, positions with their exits, orders, and the
fills of the last few sessions for the B / S marks on the charts."""

import json
from datetime import UTC, date, datetime, timedelta
from decimal import ROUND_HALF_EVEN, Decimal

from pydantic import BaseModel
from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session

from backend.analytics.backtest.charges import Charges
from backend.db.models import FnoAccountCols, FnoFillCols, FnoOrderCols
from backend.fno.calls.taken import Origin, origins
from backend.fno.paper import ledger, service
from backend.fno.paper.prices import OptionQuote
from backend.fno.paper.trades import TradeFill, round_trips
from backend.fno.paper.types import LIVE
from backend.fno.paper.wallet import PAPER, Wallet
from backend.paper import clock
from backend.reference import fno as rules

MARK_DAYS = 7  # B / S marks: fills of the last week (charts show 3-5 sessions)
ZERO = Decimal(0)


class WalletOut(BaseModel):
    opening: Decimal
    locked: Decimal  # part of the opening balance that can never be used
    cash: Decimal  # free to use (after pending orders and the locked part)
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
    strategy: str = ""  # bought for this strategy's signal; empty = placed by the user
    auto: bool = False  # by the auto switch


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
    day: date  # the trading day "today" figures belong to (the last session out of hours)
    is_today: bool


def _epoch(at: datetime) -> int:
    """SQLite (local dev) hands back naive UTC datetimes; Postgres aware ones."""
    return int((at if at.tzinfo else at.replace(tzinfo=UTC)).timestamp())


def order_out(r: FnoOrderCols) -> OrderOut:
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
        placed_ts=_epoch(r.placed_at),
        parent_id=r.parent_id,
    )


def _positions(
    book: ledger.Book,
    live: list[FnoOrderCols],
    quotes: dict[str, OptionQuote],
    opened: dict[tuple[str, str], FnoFillCols],
    why: dict[int, Origin],
) -> list[PositionOut]:
    out: list[PositionOut] = []
    for (token, product), p in book.positions.items():
        if not p.qty and not p.charges_today:
            continue  # closed before today
        legs = [r for r in live if r.token == token and r.product == product]
        stop = next((r for r in legs if r.role == "STOP"), None)
        target = next((r for r in legs if r.role == "TARGET"), None)
        q = quotes.get(token)
        first = opened.get((token, product)) if p.qty else None
        by = why.get(first.order_id) if first else None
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
                opened_ts=first.ts if first else None,
                strategy=by.strategy if by else "",
                auto=by.auto if by else False,
            )
        )
    out.sort(key=lambda x: (x.qty == 0, -(x.opened_ts or 0)))
    return out


def order_from(acc: FnoAccountCols) -> int:
    """Simulator: the first order id of the run in progress (0 for the paper wallet)."""
    return int(getattr(acc, "order_from", 0) or 0)


def snapshot(
    db: Session, user_id: int, quotes: dict[str, OptionQuote], now: int, w: Wallet = PAPER
) -> SnapshotOut:
    acc = service.account(db, user_id, w)
    today = service.view_day(now)
    all_fills = service.fills(db, user_id, w)
    fresh = service.run_from(db, user_id, w)
    book = ledger.build(
        service.ledger_fills(all_fills, fresh), acc.opening, rules.SELL_MARGIN_PCT.at(today), today
    )
    live = service.live_orders(db, user_id, w)
    blocked = service.blocked(live, book)
    start = datetime.combine(today, datetime.min.time(), clock.IST)
    end = start + timedelta(days=1)
    s_ts, e_ts = int(start.timestamp()), int(end.timestamp())
    start, end = start.astimezone(UTC), end.astimezone(UTC)
    # pending orders, and every order placed, filled or changed on that trading day
    o = w.order
    shown = db.scalars(
        select(o)
        .where(
            o.user_id == user_id,
            o.id >= order_from(acc),
            or_(
                o.status.in_(LIVE),
                and_(o.placed_at >= start, o.placed_at < end),
                and_(o.updated_at >= start, o.updated_at < end),
                and_(o.fill_ts >= s_ts, o.fill_ts < e_ts),
            ),
        )
        .order_by(o.id.desc())
    )
    opened: dict[tuple[str, str], FnoFillCols] = {}  # the fill that last opened it from flat
    running: dict[tuple[str, str], int] = {}
    for f in all_fills:
        key = (f.token, f.product)
        was = running.get(key, 0)
        running[key] = was + (f.qty if f.side == "buy" else -f.qty)
        if was == 0 and running[key]:
            opened[key] = f
    held = [opened[k].order_id for k, p in book.positions.items() if p.qty and k in opened]
    why = origins(db, user_id, held) if w is PAPER else {}
    positions = book.positions.values()
    since = now - MARK_DAYS * 86400
    return SnapshotOut(
        wallet=WalletOut(
            opening=acc.opening,
            locked=w.locked,
            cash=book.cash - blocked - w.locked,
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
        positions=_positions(book, live, quotes, opened, why),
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
            if since <= f.ts <= now and (fresh is None or f.id >= fresh)
        ],
        market_open=clock.is_open(now),
        server_ts=now,
        day=today,
        is_today=today == clock.ist_day(now),
    )


# ---------- one option's round trips (the closed-trade sheet) ----------


class TripFillOut(BaseModel):
    ts: int
    side: str
    role: str
    qty: int
    price: Decimal
    charges: Decimal


class TripOut(BaseModel):
    direction: str  # long | short
    qty: int
    opened_ts: int
    closed_ts: int | None
    avg_entry: Decimal
    avg_exit: Decimal | None
    closed_by: str | None  # role of the last fill: TARGET, STOP, EXIT, SQUAREOFF, SETTLE
    trailed: bool  # the stop that closed it was a trailing stop
    stop: Decimal | None  # the last stop loss set during the trip
    target: Decimal | None
    gross: Decimal
    charges: Decimal
    charges_detail: dict[str, Decimal]
    net: Decimal
    fills: list[TripFillOut]


class TradesOut(BaseModel):
    token: str
    symbol: str
    opt: str
    strike: Decimal
    expiry: date
    product: str
    lot_size: int
    trips: list[TripOut]


CHARGE_PARTS = ("brokerage", "stt", "exchange", "sebi", "stamp", "gst")


def _charges(raw: str) -> Charges:
    data = json.loads(raw or "{}")
    return Charges(**{k: Decimal(str(data[k])) for k in CHARGE_PARTS if k in data})


def _paise(x: Decimal) -> Decimal:
    return x.quantize(Decimal("0.01"), ROUND_HALF_EVEN)


def trades(
    db: Session, user_id: int, token: str, product: str, now: int, w: Wallet = PAPER
) -> TradesOut | None:
    """Round trips of one option that had a fill today (an overnight one keeps its start)."""
    f = w.fill
    rows = list(
        db.scalars(
            select(f)
            .where(
                f.user_id == user_id,
                f.token == token,
                f.product == product,
                f.id >= (service.run_from(db, user_id, w) or 0),
            )
            .order_by(f.ts, f.id)
        )
    )
    if not rows:
        return None
    today = service.view_day(now)
    o = w.order
    legs = list(
        db.scalars(
            select(o)
            .where(
                o.user_id == user_id,
                o.token == token,
                o.product == product,
                o.role.in_(("STOP", "TARGET")),
            )
            .order_by(o.id)
        )
    )
    orders = {o.id: o for o in legs}
    tf = [
        TradeFill(r.ts, r.side, r.role, r.qty, r.price, _charges(r.charges_detail), r.order_id)
        for r in rows
    ]
    days = {r.ts: r.day for r in rows}
    out: list[TripOut] = []
    for t in round_trips(tf):
        if not any(days[f.ts] == today for f in t.fills):
            continue
        end = t.closed_ts if t.closed_ts is not None else now
        during = [o for o in legs if t.opened_ts <= o.active_from <= end]
        stops = [o.trigger for o in during if o.role == "STOP" and o.trigger is not None]
        targets = [o.price for o in during if o.role == "TARGET" and o.price is not None]
        last = t.fills[-1]
        closer = orders.get(last.order_id)
        ch = _paise(t.charges.total)
        out.append(
            TripOut(
                direction=t.direction,
                qty=t.entry_qty,
                opened_ts=t.opened_ts,
                closed_ts=t.closed_ts,
                avg_entry=t.avg_entry,
                avg_exit=t.avg_exit,
                closed_by=t.closed_by,
                trailed=bool(t.closed and closer and closer.role == "STOP" and closer.trail),
                stop=stops[-1] if stops else None,
                target=targets[-1] if targets else None,
                gross=t.gross,
                charges=ch,
                charges_detail={k: _paise(getattr(t.charges, k)) for k in CHARGE_PARTS},
                net=t.gross - ch,
                fills=[
                    TripFillOut(
                        ts=f.ts,
                        side=f.side,
                        role=f.role,
                        qty=f.qty,
                        price=f.price,
                        charges=_paise(f.charges.total),
                    )
                    for f in t.fills
                ],
            )
        )
    r0 = rows[0]
    return TradesOut(
        token=r0.token,
        symbol=r0.symbol,
        opt=r0.opt,
        strike=r0.strike,
        expiry=r0.expiry,
        product=r0.product,
        lot_size=r0.lot_size,
        trips=out,
    )
