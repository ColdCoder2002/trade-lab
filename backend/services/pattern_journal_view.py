"""Read side of the Pattern Journal: each signal with its 4 trades as a holdings list shows them
(today's move, best and worst price since the buy, the last day it may run), and one trade's
day-by-day record. Rupee amounts are for the trade's own quantity (₹1,00,000 at the entry)."""

from dataclasses import dataclass
from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.analytics.patterns.journal import work
from backend.analytics.patterns.library import BY_ID
from backend.analytics.patterns.rules import APPROACHES, TRIGGER_DAYS
from backend.db.models import PatternSignal, PatternTrade
from backend.services import candles, holidays, pattern_edges, pattern_scan, series

SETUPS = {str(k): v for k, v in APPROACHES.items()}
TAIL = 80  # daily candles read when the scan has no tail for a stock


def add_trading_days(d: date, n: int) -> date:
    """The n-th trading day after d (n = 0: d itself)."""
    out = d
    while n > 0:
        out += timedelta(days=1)
        if holidays.is_trading_day(out):
            n -= 1
    return out


@dataclass(frozen=True)
class TradeView:
    row: PatternTrade
    last_close: int | None  # paise; running: the latest close, else the exit
    today: int | None  # paise of P&L on the latest candle (running only)
    high: int | None  # best high since the buy (paise)
    low: int | None  # lowest low since the buy (paise)
    exit_by: date | None  # last day it may run (time exit)

    @property
    def net_bp(self) -> int | None:
        r = self.row
        return None if r.gross_bp is None or r.cost_bp is None else r.gross_bp - r.cost_bp

    @property
    def net_paise(self) -> int | None:
        r = self.row
        if r.qty is None or r.entry is None or self.net_bp is None:
            return None
        return round(r.qty * r.entry * self.net_bp / 10_000)


@dataclass(frozen=True)
class SignalView:
    signal: PatternSignal
    name: str  # company
    buy_above: int | None  # paise: the pattern's high (entry B)
    buy_until: date  # entry B must happen by this day
    trades: dict[str, TradeView]


def _since(tail: list[series.Bar], day: date | None) -> list[series.Bar]:
    return [b for b in tail if day is not None and series.ist(b.ts).date() >= day]


def listing(db: Session, names: dict[str, str]) -> tuple[list[SignalView], date | None]:
    """Every signal, newest first, and the latest candle day seen."""
    sigs = list(
        db.scalars(select(PatternSignal).order_by(PatternSignal.formed.desc(), PatternSignal.id))
    )
    if not sigs:
        return [], None
    trades: dict[int, dict[str, PatternTrade]] = {}
    for t in db.scalars(
        select(PatternTrade).where(PatternTrade.signal_id.in_([s.id for s in sigs]))
    ):
        trades.setdefault(t.signal_id, {})[t.code] = t
    tails = pattern_scan.tails(db, list({s.token for s in sigs}))
    latest: date | None = None
    out = []
    for s in sigs:
        tail = tails.get(s.token) or (candles.load(db, s.token, "1d") or [])[-TAIL:]
        if tail:
            d = series.ist(tail[-1].ts).date()
            latest = d if latest is None or d > latest else latest
        p = BY_ID.get(s.pattern)
        start = [b for b in tail if series.ist(b.ts).date() <= s.formed][-(p.bars if p else 1) :]
        buy_above = (
            max(b.h for b in start)
            if start and series.ist(start[-1].ts).date() == s.formed
            else None
        )
        views = {}
        for code, row in sorted(trades.get(s.id, {}).items()):
            held = _since(tail, row.entry_day)
            if row.exit_day is not None:
                held = [b for b in held if series.ist(b.ts).date() <= row.exit_day]
            today = None
            if row.status == "running" and held and row.qty:
                prev = held[-2].c if len(held) > 1 else row.entry
                today = None if prev is None else row.qty * (held[-1].c - prev)
            hold = SETUPS[code].hold if code in SETUPS else 0
            views[code] = TradeView(
                row=row,
                last_close=held[-1].c if row.status == "running" and held else row.exit,
                today=today,
                high=max((b.h for b in held), default=None),
                low=min((b.low for b in held), default=None),
                exit_by=add_trading_days(row.entry_day, hold - 1)
                if row.entry_day and hold
                else None,
            )
        out.append(
            SignalView(
                signal=s,
                name=names.get(s.symbol, s.symbol),
                buy_above=buy_above,
                buy_until=add_trading_days(s.formed, TRIGGER_DAYS),
                trades=views,
            )
        )
    return out, latest


@dataclass(frozen=True)
class Day:
    day: date
    close: int  # paise
    day_pnl: int  # paise, for the trade's quantity, before charges
    total_pnl: int
    stop: int | None  # the stop in force for the next day


def days(db: Session, sig: PatternSignal, code: str) -> list[Day]:
    """One trade's record from the buy to the exit (or today), with its stop each day."""
    rows = candles.load(db, sig.token, "1d") or []
    when = [series.ist(b.ts).date() for b in rows]
    if sig.formed not in when or code not in SETUPS:
        return []
    ways = work(
        pattern_edges.bars_of(rows), [b.ts for b in rows], sig.pattern, when.index(sig.formed)
    )
    way = {str(k): v for k, v in ways.items()}[code]
    t = way.trade
    if t is None or t.entry <= 0:
        return []
    qty = max(1, int(100_000 // t.entry))
    entry = round(t.entry * 100)
    out = []
    prev = entry
    for k in range(t.entry_i, t.exit_i + 1):
        close = rows[k].c if not (k == t.exit_i and t.outcome != "open") else round(t.exit * 100)
        stop_i = k - t.entry_i
        stop = way.stops[stop_i] if stop_i < len(way.stops) else None
        out.append(
            Day(
                day=when[k],
                close=close,
                day_pnl=qty * (close - prev),
                total_pnl=qty * (close - entry),
                stop=None if stop is None else round(stop * 100),
            )
        )
        prev = close
    return out
