"""What the paper trading page shows: funds, positions, holdings, orders and trades.

Positions = intraday (MIS) and today's delivery (CNC) trades; holdings = delivery shares
bought before today. Money as exact decimal strings.
"""

from datetime import date
from decimal import Decimal

from pydantic import BaseModel
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from backend.db.models import Instrument, PaperFill, PaperOrder
from backend.paper import clock, ledger
from backend.paper.matching import paise
from backend.paper.types import LIVE
from backend.services import paper
from backend.services.paper_prices import LiveQuote

ZERO = Decimal(0)


class FundsOut(BaseModel):
    opening: str
    cash: str  # free cash before pending orders
    blocked: str  # set aside for pending orders
    available: str
    intraday_margin: str
    delivery_value: str  # cost of delivery shares held
    realized: str
    charges: str
    unrealized: str
    day_pnl: str
    total_pnl: str  # realized + unrealized - charges
    equity: str  # opening + total P&L
    leverage: str
    broker: str
    resets: int
    mtf_margin: str = "0.00"  # own money in MTF positions
    mtf_funded: str = "0.00"  # broker-funded part
    interest: str = "0.00"  # MTF interest so far (sold + accrued)
    mtf_leverage: str = "4"
    mtf_rate: str = "0.041"  # % a day
    invested: str = "0.00"  # delivery shares at cost + own money in MTF
    current: str = "0.00"  # what that is worth now (MTF after interest)


class PositionOut(BaseModel):
    symbol: str
    token: str  # Angel token on NSE, for live prices in the browser
    name: str = ""
    product: str
    qty: int
    avg: str | None
    ltp: str | None
    realized: str  # today
    unrealized: str
    pnl: str
    pnl_pct: str | None


class HoldingOut(BaseModel):
    symbol: str
    token: str  # Angel token on NSE, for live prices in the browser
    name: str = ""
    qty: int
    avg: str
    ltp: str | None
    prev_close: str | None
    invested: str
    value: str | None
    pnl: str
    pnl_pct: str
    day_change: str


class OrderOut(BaseModel):
    id: int
    symbol: str
    side: str
    product: str
    kind: str
    role: str
    qty: int
    price: str | None
    trigger: str | None
    target: str | None
    stop: str | None
    status: str
    reason: str
    amo: bool
    parent_id: int | None
    valid_day: date | None
    fill_price: str | None
    fill_ts: int | None
    placed_at: str
    source: str


class FillOut(BaseModel):
    id: int
    order_id: int
    symbol: str
    side: str
    product: str
    qty: int
    price: str
    ts: int
    day: date
    charges: str


class MtfOut(BaseModel):
    symbol: str
    token: str  # Angel token on NSE, for live prices in the browser
    name: str = ""
    qty: int
    avg: str
    ltp: str | None
    invested: str  # cost of the shares
    own: str  # paid by you (cost / leverage)
    funded: str  # paid by the broker
    value: str | None
    interest: str  # accrued on these shares so far
    pnl: str  # value - cost - interest
    pnl_pct: str  # on your own money
    day_change: str
    days: int  # since the oldest lot was bought
    leverage: str  # this stock's MTF leverage (100 / NSE margin %, at most 4x)


class SnapshotOut(BaseModel):
    funds: FundsOut
    positions: list[PositionOut]
    holdings: list[HoldingOut]
    mtf: list[MtfOut] = []
    orders: list[OrderOut]
    trades: list[FillOut]
    new_fills: list[FillOut]
    market_open: bool
    time: int


def _s(v: Decimal | None) -> str | None:
    return None if v is None else str(v)


def order_out(r: PaperOrder) -> OrderOut:
    return OrderOut(
        id=r.id,
        symbol=r.symbol,
        side=r.side,
        product=r.product,
        kind=r.kind,
        role=r.role,
        qty=r.qty,
        price=_s(r.price),
        trigger=_s(r.trigger),
        target=_s(r.target),
        stop=_s(r.stop),
        status=r.status,
        reason=r.reason,
        amo=r.amo,
        parent_id=r.parent_id,
        valid_day=r.valid_day,
        fill_price=_s(r.fill_price),
        fill_ts=r.fill_ts,
        placed_at=r.placed_at.isoformat(),
        source=r.source,
    )


def fill_out(f: PaperFill) -> FillOut:
    return FillOut(
        id=f.id,
        order_id=f.order_id,
        symbol=f.symbol,
        side=f.side,
        product=f.product,
        qty=f.qty,
        price=str(f.price),
        ts=f.ts,
        day=f.day,
        charges=str(f.charges),
    )


def _pct(pnl: Decimal, base: Decimal) -> str | None:
    return str((pnl / base * 100).quantize(Decimal("0.01"))) if base else None


def _position(p: ledger.Position, lots: list[ledger.Lot], q: LiveQuote | None) -> PositionOut:
    qty = sum(lot.qty for lot in lots)
    cost = sum((lot.price * abs(lot.qty) for lot in lots), ZERO)
    avg = paise(cost / abs(qty)) if qty else None
    unreal = paise((q.ltp * qty) - (cost if qty > 0 else -cost)) if q is not None and qty else ZERO
    pnl = p.realized_today + unreal
    return PositionOut(
        symbol=p.symbol,
        token=p.token,
        product=p.product,
        qty=qty,
        avg=_s(avg),
        ltp=_s(q.ltp if q else None),
        realized=str(paise(p.realized_today)),
        unrealized=str(unreal),
        pnl=str(paise(pnl)),
        pnl_pct=_pct(pnl, cost) if qty else None,
    )


def _holding(p: ledger.Position, lots: list[ledger.Lot], q: LiveQuote | None) -> HoldingOut:
    qty = sum(lot.qty for lot in lots)
    cost = sum((lot.price * lot.qty for lot in lots), ZERO)
    value = q.ltp * qty if q else None
    pnl = paise(value - cost) if value is not None else ZERO
    day = paise((q.ltp - q.prev_close) * qty) if q else ZERO
    return HoldingOut(
        symbol=p.symbol,
        token=p.token,
        qty=qty,
        avg=str(paise(cost / qty)),
        ltp=_s(q.ltp if q else None),
        prev_close=_s(q.prev_close if q else None),
        invested=str(paise(cost)),
        value=_s(paise(value) if value is not None else None),
        pnl=str(pnl),
        pnl_pct=_pct(pnl, cost) or "0",
        day_change=str(day),
    )


def _mtf(p: ledger.Position, book: ledger.Book, q: LiveQuote | None, today: date) -> MtfOut:
    qty = p.qty
    cost = p.cost
    own = paise(cost / book.mtf.lev(p.token))
    interest = paise(book.accrued(p))
    value = paise(q.ltp * qty) if q else None
    pnl = paise((value if value is not None else cost) - cost - interest)
    day = ZERO
    if q:
        for lot in p.lots:
            base = q.prev_close if lot.day < today else lot.price
            day += (q.ltp - base) * lot.qty
    return MtfOut(
        symbol=p.symbol,
        token=p.token,
        qty=qty,
        avg=str(paise(cost / qty)),
        ltp=_s(q.ltp if q else None),
        invested=str(paise(cost)),
        own=str(own),
        funded=str(paise(cost) - own),
        value=_s(value),
        interest=str(interest),
        pnl=str(pnl),
        pnl_pct=_pct(pnl, own) or "0",
        day_change=str(paise(day)),
        days=(today - min(lot.day for lot in p.lots)).days,
        leverage=f"{book.mtf.lev(p.token):.2f}",
    )


def snapshot(
    db: Session,
    user_id: int,
    quotes: dict[str, LiveQuote],
    new_fills: list[PaperFill],
    today: date,
    now: int,
    market_open: bool,
) -> SnapshotOut:
    acc = paper.account(db, user_id)
    book = paper.build_book(db, user_id, acc.opening, today)
    rows = paper.live_orders(db, user_id)
    blocked = paper.blocked(rows, book)
    positions: list[PositionOut] = []
    holdings: list[HoldingOut] = []
    mtf: list[MtfOut] = []
    unreal = day = ZERO
    held = ZERO  # unrealised P&L of delivery and MTF shares
    tokens = {tok for tok, _ in book.positions}
    names = (
        dict(
            db.execute(
                select(Instrument.token, Instrument.name).where(Instrument.token.in_(tokens))
            )
            .tuples()
            .all()
        )
        if tokens
        else {}
    )
    for (tok, prod), p in sorted(book.positions.items(), key=lambda kv: (kv[1].symbol, kv[0][1])):
        q = quotes.get(tok)
        if prod == "MTF":
            if p.lots:
                m = _mtf(p, book, q, today)
                m.name = names.get(tok, "")
                mtf.append(m)
                unreal += Decimal(m.pnl) + Decimal(m.interest)
                held += Decimal(m.pnl)
                day += Decimal(m.day_change)
            continue
        today_lots = p.lots if prod == "MIS" else p.lots_where(today, held_before=False)
        if today_lots or p.traded_today:
            row = _position(p, today_lots, q)
            row.name = names.get(tok, "")
            positions.append(row)
            unreal += Decimal(row.unrealized)
            if prod == "CNC":
                held += Decimal(row.unrealized)
            day += Decimal(row.pnl)
        old = p.lots_where(today, held_before=True) if prod == "CNC" else []
        if old:
            h = _holding(p, old, q)
            h.name = names.get(tok, "")
            holdings.append(h)
            unreal += Decimal(h.pnl)
            held += Decimal(h.pnl)
            day += Decimal(h.day_change)
    charges_today = sum((p.charges_today for p in book.positions.values()), ZERO)
    total = book.realized + unreal - book.charges - book.interest
    invested = paise(book.delivery_cost + book.mtf_margin)
    funds = FundsOut(
        opening=f"{acc.opening:.2f}",
        cash=str(paise(book.cash)),
        blocked=str(blocked),
        available=str(paise(book.cash - blocked)),
        intraday_margin=str(book.intraday_margin),
        delivery_value=str(paise(book.delivery_cost)),
        realized=str(paise(book.realized)),
        charges=str(paise(book.charges)),
        unrealized=str(paise(unreal)),
        day_pnl=str(paise(day - charges_today)),
        total_pnl=str(paise(total)),
        equity=str(paise(acc.opening + total)),
        leverage=str(book.leverage),
        broker=acc.broker,
        resets=acc.resets,
        mtf_margin=str(book.mtf_margin),
        mtf_funded=str(paise(book.mtf_funded)),
        interest=str(book.interest),
        mtf_leverage=str(book.mtf.leverage),
        mtf_rate=str(book.mtf.daily_rate * 100),
        invested=str(invested),
        current=str(paise(invested + held)),
    )
    shown = db.scalars(
        select(PaperOrder)
        .where(
            PaperOrder.user_id == user_id,
            or_(
                PaperOrder.status.in_(LIVE),
                PaperOrder.valid_day >= today,
                PaperOrder.fill_ts >= clock.session(today).open - 9 * 3600,
            ),
        )
        .order_by(PaperOrder.id.desc())
        .limit(200)
    )
    trades = db.scalars(
        select(PaperFill)
        .where(PaperFill.user_id == user_id, PaperFill.day == today)
        .order_by(PaperFill.ts.desc(), PaperFill.id.desc())
    )
    return SnapshotOut(
        funds=funds,
        positions=positions,
        holdings=holdings,
        mtf=mtf,
        orders=[order_out(r) for r in shown],
        trades=[fill_out(f) for f in trades],
        new_fills=[fill_out(f) for f in new_fills],
        market_open=market_open,
        time=now,
    )


def history(db: Session, user_id: int, limit: int, before: int | None) -> list[FillOut]:
    q = select(PaperFill).where(PaperFill.user_id == user_id)
    if before is not None:
        q = q.where(PaperFill.id < before)
    rows = db.scalars(q.order_by(PaperFill.id.desc()).limit(limit))
    return [fill_out(f) for f in rows]
