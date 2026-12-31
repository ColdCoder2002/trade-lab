"""F&O paper wallet history: funds, profit or loss per day (the heatmap), capital rules, and
the trade journal with the user's own notes. Read from stored fills only (no Angel calls)."""

from datetime import date
from decimal import Decimal
from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.api.deps import require_user
from backend.core.errors import ApiError
from backend.db.models import FnoCall, FnoCallSend, FnoPaperNote, FnoPaperOrder, User, utcnow
from backend.db.session import get_db
from backend.fno.paper import capital, history, service
from backend.fno.paper.wallet import PAPER
from backend.fno.strategies import BY_KEY
from backend.paper import clock

router = APIRouter()

UserDep = Annotated[User, Depends(require_user)]
Db = Annotated[Session, Depends(get_db)]
ZERO = Decimal(0)
JOURNAL_MAX = 1000  # newest trips returned


class FundsOut(BaseModel):
    total: Decimal  # the wallet: Rs 10 lakh
    locked: Decimal  # never usable
    capital: Decimal  # the part that trades
    equity: Decimal  # capital + net P&L of closed trades
    available: Decimal  # free now (after open positions and pending orders)
    in_use: Decimal  # premium and margin of open positions + pending orders


class TotalsOut(BaseModel):
    net: Decimal
    gross: Decimal
    charges: Decimal
    trades: int
    wins: int
    win_rate: Decimal | None
    avg_win: Decimal | None
    avg_loss: Decimal | None
    best_day: Decimal | None
    worst_day: Decimal | None
    green_days: int
    red_days: int
    first_day: date | None


class DayOut(BaseModel):
    day: date
    net: Decimal
    trades: int
    wins: int


class GateOut(BaseModel):
    blocked: str | None
    until: int | None
    risk_pct: Decimal
    risk_rs: Decimal  # rupees at risk per trade right now
    day_pnl: Decimal
    week_pnl: Decimal
    month_pnl: Decimal
    day_limit: Decimal
    week_limit: Decimal
    month_limit: Decimal
    stops_in_a_row: int
    peak: Decimal


class SummaryOut(BaseModel):
    funds: FundsOut
    totals: TotalsOut
    days: list[DayOut]
    rules: GateOut
    today: date


@router.get("/api/fno/paper/summary", response_model=SummaryOut)
def summary(user: UserDep, db: Db) -> SummaryOut:
    now = service.now_ts()
    today = clock.ist_day(now)
    acc = service.account(db, user.id)
    rows = service.fills(db, user.id)
    book = service.build_book(db, user.id, acc.opening, today)
    blocked = service.blocked(service.live_orders(db, user.id), book)
    trips = history.trips(rows)
    days = history.days(rows, trips)
    closed = [t for t in trips if t.trip.closed_ts is not None]
    won = [t.net for t in closed if t.net > 0]
    lost = [t.net for t in closed if t.net <= 0]
    gross = sum((d.gross for d in days), ZERO)
    charges = sum((d.charges for d in days), ZERO)
    nets = [d.net for d in days]
    g = history.gate(db, user.id, now)
    cap = capital.CAPITAL
    return SummaryOut(
        funds=FundsOut(
            total=acc.opening,
            locked=PAPER.locked,
            capital=acc.opening - PAPER.locked,
            equity=acc.opening - PAPER.locked + gross - charges,
            available=book.cash - blocked - PAPER.locked,
            in_use=book.premium_held + book.margin_held + blocked,
        ),
        totals=TotalsOut(
            net=gross - charges,
            gross=gross,
            charges=charges,
            trades=len(closed),
            wins=len(won),
            win_rate=(Decimal(len(won) * 100) / len(closed)).quantize(Decimal("0.1"))
            if closed
            else None,
            avg_win=(sum(won, ZERO) / len(won)).quantize(Decimal("0.01")) if won else None,
            avg_loss=(sum(lost, ZERO) / len(lost)).quantize(Decimal("0.01")) if lost else None,
            best_day=max(nets) if nets else None,
            worst_day=min(nets) if nets else None,
            green_days=sum(1 for n in nets if n > 0),
            red_days=sum(1 for n in nets if n < 0),
            first_day=days[0].day if days else None,
        ),
        days=[DayOut(day=d.day, net=d.net, trades=d.trades, wins=d.wins) for d in days],
        rules=GateOut(
            blocked=g.blocked,
            until=g.until,
            risk_pct=g.risk_pct,
            risk_rs=(cap * g.risk_pct / 100).quantize(Decimal("1")),
            day_pnl=g.day_pnl,
            week_pnl=g.week_pnl,
            month_pnl=g.month_pnl,
            day_limit=cap * capital.DAY_LOSS_PCT / 100,
            week_limit=cap * capital.WEEK_LOSS_PCT / 100,
            month_limit=cap * capital.MONTH_LOSS_PCT / 100,
            stops_in_a_row=g.stops_in_a_row,
            peak=g.peak,
        ),
        today=today,
    )


# ---------- journal ----------


class NoteOut(BaseModel):
    why: str
    review: str


class TripOut(BaseModel):
    order_id: int
    symbol: str
    opt: str
    strike: Decimal
    expiry: date
    product: str
    direction: str
    qty: int
    lots: int
    opened_ts: int
    closed_ts: int | None
    avg_entry: Decimal
    avg_exit: Decimal | None
    closed_by: str | None
    gross: Decimal
    charges: Decimal
    net: Decimal
    call: str | None  # strategy name when the trade was taken from a live call
    note: NoteOut | None


class JournalOut(BaseModel):
    trips: list[TripOut]


def _calls(db: Session, user_id: int, order_ids: list[int]) -> dict[int, str]:
    if not order_ids:
        return {}
    q = (
        select(FnoCallSend.order_id, FnoCall.strategy)
        .join(FnoCall, FnoCall.id == FnoCallSend.call_id)
        .where(FnoCallSend.user_id == user_id, FnoCallSend.order_id.in_(order_ids))
    )
    out: dict[int, str] = {}
    for oid, key in db.execute(q):
        if oid is not None:
            s = BY_KEY.get(key)
            out[oid] = s.name if s else key
    # watch signals are cleared the next day: their trades keep a plain label
    watch = select(FnoPaperOrder.id).where(
        FnoPaperOrder.user_id == user_id,
        FnoPaperOrder.id.in_(order_ids),
        FnoPaperOrder.source.in_(("watch", "auto")),
    )
    for oid in db.scalars(watch):
        out.setdefault(oid, "Watch signal")
    return out


@router.get("/api/fno/paper/journal", response_model=JournalOut)
def journal(user: UserDep, db: Db) -> JournalOut:
    trips = history.trips(service.fills(db, user.id))[-JOURNAL_MAX:]
    ids = [t.order_id for t in trips]
    notes = {
        n.order_id: n
        for n in db.scalars(select(FnoPaperNote).where(FnoPaperNote.user_id == user.id))
    }
    calls = _calls(db, user.id, ids)
    out: list[TripOut] = []
    for t in reversed(trips):
        rt = t.trip
        n = notes.get(t.order_id)
        out.append(
            TripOut(
                order_id=t.order_id,
                symbol=t.symbol,
                opt=t.opt,
                strike=t.strike,
                expiry=t.expiry,
                product=t.product,
                direction=rt.direction,
                qty=rt.entry_qty,
                lots=rt.entry_qty // t.lot_size if t.lot_size else 0,
                opened_ts=rt.opened_ts,
                closed_ts=rt.closed_ts,
                avg_entry=rt.avg_entry,
                avg_exit=rt.avg_exit,
                closed_by=rt.closed_by,
                gross=rt.gross,
                charges=history.paise(rt.charges.total),
                net=t.net,
                call=calls.get(t.order_id),
                note=NoteOut(why=n.why, review=n.review) if n else None,
            )
        )
    return JournalOut(trips=out)


class NoteIn(BaseModel):
    why: str = Field(default="", max_length=2000)
    review: str = Field(default="", max_length=2000)

    @field_validator("why", "review")
    @classmethod
    def _trim(cls, v: str) -> str:
        return v.strip()


@router.put("/api/fno/paper/journal/{order_id}", response_model=NoteOut)
def save_note(order_id: int, body: NoteIn, user: UserDep, db: Db) -> NoteOut:
    """Write or change the note on one of the user's own trades (keyed by its opening order)."""
    order = db.scalar(
        select(FnoPaperOrder).where(FnoPaperOrder.id == order_id, FnoPaperOrder.user_id == user.id)
    )
    if order is None:
        raise ApiError(404, "no_trade", "Trade not found.")
    note = db.scalar(
        select(FnoPaperNote).where(
            FnoPaperNote.user_id == user.id, FnoPaperNote.order_id == order_id
        )
    )
    if note is None:
        note = FnoPaperNote(user_id=user.id, order_id=order_id, why="", review="")
        db.add(note)
    note.why, note.review, note.updated_at = body.why, body.review, utcnow()
    db.commit()
    return NoteOut(why=note.why, review=note.review)
