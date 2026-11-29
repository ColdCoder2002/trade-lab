"""Pattern Journal (Journal → Candlestick): every top-pattern signal and its 4 paper trades,
and one trade's day-by-day record. Shared computed data, like the Signal Board."""

from datetime import date, timedelta

from fastapi import APIRouter
from pydantic import BaseModel
from sqlalchemy import select

from backend.analytics.patterns.confirm import Values, count, passed
from backend.analytics.patterns.library import BY_ID
from backend.analytics.patterns.rules import ABOUT, ALERTS, APPROACHES
from backend.api.deps import Db, Found
from backend.core.errors import ApiError
from backend.db.models import Instrument, PatternSignal
from backend.services import pattern_journal_view as view
from backend.services import pattern_week

router = APIRouter(prefix="/api/journal/patterns")


def _rs(paise: int | None) -> float | None:
    return None if paise is None else round(paise / 100, 2)


def _pct(bp: int | None) -> float | None:
    return None if bp is None else round(bp / 100, 2)


class TradeOut(BaseModel):
    code: str
    status: str  # waiting / running / target / stop / trail / time / not_bought / skipped
    skip: str | None  # why it was skipped (gap / too_wide / too_close / ...)
    qty: int | None
    entry_day: date | None
    entry: float | None
    stop: float | None  # first stop
    cur_stop: float | None  # stop in force now (trailing moves it)
    target: float | None
    exit_day: date | None  # exit, or the latest close while running
    exit: float | None
    last: float | None  # running: latest close; closed: the exit price
    gross: float | None  # % before charges
    cost: float | None  # % charges + slippage
    net: float | None  # % after them
    net_rs: float | None
    today_rs: float | None  # running: P&L on the latest candle
    high: float | None  # best high since the buy
    low: float | None
    days: int | None  # market days held
    exit_by: date | None  # last day it may run


class ChecksOut(BaseModel):
    n: int
    ok: list[bool | None]


class SignalOut(BaseModel):
    id: int
    symbol: str
    name: str
    pattern: str
    pattern_name: str
    formed: date
    rank: int
    edge_avg: float  # the stock's record for this pattern when it formed
    edge_trades: int
    edge_win: float
    checks: ChecksOut | None
    buy_above: float | None  # entry B: the pattern's high
    buy_until: date
    trades: dict[str, TradeOut]


class ApproachOut(BaseModel):
    code: str
    name: str
    how: str
    alerts: bool


class JournalOut(BaseModel):
    updated: date | None  # latest candle seen
    started: date | None  # first signal
    approaches: list[ApproachOut]
    signals: list[SignalOut]


def _trade(t: view.TradeView) -> TradeOut:
    r = t.row
    return TradeOut(
        code=r.code,
        status=r.status,
        skip=r.skip,
        qty=r.qty,
        entry_day=r.entry_day,
        entry=_rs(r.entry),
        stop=_rs(r.stop),
        cur_stop=_rs(r.cur_stop),
        target=_rs(r.target),
        exit_day=r.exit_day,
        exit=_rs(r.exit),
        last=_rs(t.last_close),
        gross=_pct(r.gross_bp),
        cost=_pct(r.cost_bp),
        net=_pct(t.net_bp),
        net_rs=_rs(t.net_paise),
        today_rs=_rs(t.today),
        high=_rs(t.high),
        low=_rs(t.low),
        days=r.days,
        exit_by=t.exit_by,
    )


def _checks(s: PatternSignal) -> ChecksOut | None:
    v = Values.loads(s.checks)
    return None if v is None else ChecksOut(n=count(v, "bull"), ok=passed(v, "bull"))


@router.get("", response_model=JournalOut)
def journal(_: Found, db: Db) -> JournalOut:
    names = dict(db.execute(select(Instrument.symbol, Instrument.name)).tuples().all())
    sigs, latest = view.listing(db, names)
    return JournalOut(
        updated=latest,
        started=min((v.signal.formed for v in sigs), default=None),
        approaches=[
            ApproachOut(code=a.code, name=a.name, how=a.how, alerts=a.code == ALERTS) for a in ABOUT
        ],
        signals=[
            SignalOut(
                id=v.signal.id,
                symbol=v.signal.symbol,
                name=v.name,
                pattern=v.signal.pattern,
                pattern_name=BY_ID[v.signal.pattern].name
                if v.signal.pattern in BY_ID
                else v.signal.pattern,
                formed=v.signal.formed,
                rank=v.signal.rank,
                edge_avg=float(v.signal.edge_avg),
                edge_trades=v.signal.edge_trades,
                edge_win=float(v.signal.edge_win),
                checks=_checks(v.signal),
                buy_above=_rs(v.buy_above),
                buy_until=v.buy_until,
                trades={c: _trade(t) for c, t in v.trades.items()},
            )
            for v in sigs
        ],
    )


class WeekClosedOut(BaseModel):
    symbol: str
    pattern: str
    pattern_name: str
    status: str
    net_rs: float
    net_pct: float
    days: int


class WeekDayOut(BaseModel):
    day: date
    pnl: float  # ₹ of all trades that day, before charges


class WeekRunningOut(BaseModel):
    symbol: str
    net_rs: float  # at the week's last close, before charges


class WeekOut(BaseModel):
    code: str
    start: date
    end: date
    prev: date  # Monday of the week before
    next: date | None  # Monday of the week after (None: this is the latest)
    new: int
    bought: int
    not_bought: int
    closed: list[WeekClosedOut]
    running: list[WeekRunningOut]
    booked: float
    open_rs: float
    won: int
    per_trade: float | None
    days: list[WeekDayOut]
    ways: dict[str, float | None]


@router.get("/week", response_model=WeekOut)
def week(_: Found, db: Db, code: str = "B1", monday: date | None = None) -> WeekOut:
    """One Mon-Fri week of the journal for one approach (default: the latest week with data)."""
    if code not in APPROACHES:
        raise ApiError(400, "unknown_approach", "Approach must be A1, A2, B1 or B2.")
    views, latest = view.listing(db, {})
    newest = pattern_week.week_of(latest or date.today())[0]
    start, end = pattern_week.week_of(monday or newest)
    w = pattern_week.build(db, views, code, start, end)
    nxt = start + timedelta(days=7)
    return WeekOut(
        code=code,
        start=start,
        end=end,
        prev=start - timedelta(days=7),
        next=nxt if nxt <= newest else None,
        new=w.new,
        bought=w.bought,
        not_bought=w.not_bought,
        closed=[
            WeekClosedOut(
                symbol=c.symbol,
                pattern=c.pattern,
                pattern_name=BY_ID[c.pattern].name if c.pattern in BY_ID else c.pattern,
                status=c.status,
                net_rs=round(c.net_rs, 2),
                net_pct=round(c.net_pct, 2),
                days=c.days,
            )
            for c in w.closed
        ],
        running=[WeekRunningOut(symbol=r.symbol, net_rs=round(r.net_rs, 2)) for r in w.running],
        booked=w.booked,
        open_rs=w.open_rs,
        won=w.won,
        per_trade=w.per_trade,
        days=[WeekDayOut(day=d, pnl=v) for d, v in w.days],
        ways=w.ways,
    )


class DayOut(BaseModel):
    day: date
    close: float
    day_rs: float  # before charges
    total_rs: float
    stop: float | None  # stop in force for the next day


@router.get("/{signal_id}/days", response_model=list[DayOut])
def trade_days(signal_id: int, code: str, _: Found, db: Db) -> list[DayOut]:
    sig = db.get(PatternSignal, signal_id)
    if sig is None:
        raise ApiError(404, "not_found", "No such signal.")
    return [
        DayOut(
            day=d.day,
            close=d.close / 100,
            day_rs=d.day_pnl / 100,
            total_rs=d.total_pnl / 100,
            stop=_rs(d.stop),
        )
        for d in view.days(db, sig, code)
    ]
