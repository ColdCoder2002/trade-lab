"""Pattern Journal (nightly, after the pattern scan): every ★ top pattern that forms becomes a
signal, traded on paper 4 ways; open trades are worked out again from the day's candles.

Shared by all users (computed from the scan, like the Signal Board): no user data inside."""

import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.analytics.patterns.journal import Way, work
from backend.analytics.patterns.library import BY_ID
from backend.analytics.patterns.rules import APPROACHES
from backend.db.models import PatternSignal, PatternTrade, utcnow
from backend.services import candles, holidays, pattern_edges, pattern_scan, series

RECENT_SCANS = 3  # scan days read for new signals (a missed night is picked up later)


@dataclass(frozen=True)
class Change:
    signal_id: int
    code: str
    before: str | None  # None: new
    after: str


@dataclass(frozen=True)
class RunResult:
    new_signals: list[int]
    changes: list[Change]
    processed: int
    done: bool
    remaining: int
    last_id: int | None


def _paise(v: float | None) -> int | None:
    return None if v is None else round(v * 100)


def formed_day(state: str, day: date) -> date:
    """The scan stores a pattern that broke out today as "triggered" on today; it formed the
    trading day before."""
    return holidays.previous_trading_day(day) if state == "triggered" else day


def record(db: Session) -> list[int]:
    """New signals from the last scans: bullish hits that are one of their stock's top patterns.
    Returns the new signal ids."""
    hits = pattern_scan.for_days(db, pattern_scan.recent_days(db, RECENT_SCANS))
    hits = [(h, i) for h, i in hits if h.side == "bull" and h.pattern in BY_ID]
    tops = pattern_edges.tops(db, [h.token for h, _ in hits])
    new: list[int] = []
    for h, inst in hits:
        e = tops.get(h.token, {}).get(h.pattern)
        if e is None or e.rank is None:
            continue
        formed = formed_day(h.state, h.day)
        exists = db.scalar(
            select(PatternSignal.id).where(
                PatternSignal.token == h.token,
                PatternSignal.pattern == h.pattern,
                PatternSignal.formed == formed,
            )
        )
        if exists is not None:
            continue
        sig = PatternSignal(
            token=h.token,
            symbol=inst.symbol,
            pattern=h.pattern,
            formed=formed,
            rank=e.rank,
            edge_avg=Decimal(str(e.avg)),
            edge_trades=e.trades,
            edge_win=Decimal(str(e.win_rate)),
            checks=h.checks,
            done=False,
        )
        db.add(sig)
        db.flush()
        new.append(sig.id)
    db.commit()
    return new


def _fill(row: PatternTrade, w: Way, ts: list[int]) -> None:
    row.status, row.skip = w.status, w.skip
    t = w.trade
    if t is None:
        row.qty = row.entry_day = row.entry = row.stop = row.target = row.cur_stop = None
        row.exit_day = row.exit = row.gross_bp = row.cost_bp = row.days = None
    else:
        row.qty = max(1, int(100_000 // t.entry)) if t.entry > 0 else None
        row.entry_day = series.ist(ts[t.entry_i]).date()
        row.entry, row.stop, row.target = _paise(t.entry), _paise(t.stop), _paise(t.target)
        row.cur_stop = _paise(w.stops[-1]) if w.stops else _paise(t.stop)
        row.exit_day = series.ist(ts[t.exit_i]).date()
        row.exit = _paise(t.exit)
        row.gross_bp, row.cost_bp = round(t.ret_pct * 100), round(t.cost_pct * 100)
        row.days = t.bars_held
    row.updated_at = utcnow()


def update_signal(db: Session, sig: PatternSignal) -> list[Change]:
    """Work the signal's 4 trades out again from its stock's stored daily candles."""
    rows = candles.load(db, sig.token, "1d") or []
    days = [series.ist(b.ts).date() for b in rows]
    if sig.formed not in days:
        return []  # candles not stored yet: try again tomorrow
    ts = [b.ts for b in rows]
    ways = work(pattern_edges.bars_of(rows), ts, sig.pattern, days.index(sig.formed))
    have = {
        t.code: t for t in db.scalars(select(PatternTrade).where(PatternTrade.signal_id == sig.id))
    }
    changes = []
    for code in APPROACHES:
        w = ways[code]
        row = have.get(code)
        before = row.status if row is not None else None
        if row is None:
            row = PatternTrade(signal_id=sig.id, code=code)
            db.add(row)
        _fill(row, w, ts)
        if before != w.status:
            changes.append(Change(sig.id, code, before, w.status))
    sig.done = all(ways[c].final for c in APPROACHES)
    return changes


def run(
    db: Session,
    cursor: int | None,
    budget_s: float,
    clock: Callable[[], float] = time.monotonic,
) -> RunResult:
    """Record new signals (first call only), then update open signals with an id above
    `cursor` until the time budget is used; call again with the last id while not done."""
    start = clock()
    new = record(db) if cursor is None else []
    q = select(PatternSignal).where(PatternSignal.done.is_(False))
    if cursor is not None:
        q = q.where(PatternSignal.id > cursor)
    todo = list(db.scalars(q.order_by(PatternSignal.id)))
    changes: list[Change] = []
    n = 0
    last = cursor
    for sig in todo:
        if n and clock() - start > budget_s:
            break
        changes += update_signal(db, sig)
        db.commit()
        last = sig.id
        n += 1
    remaining = len(todo) - n
    return RunResult(new, changes, n, remaining == 0, remaining, last)
