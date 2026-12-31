"""Signal Journal: the forward test of the Signal Board (and of the user's own picks).

Rule v2, the same for every board row so results compare: entry at the next session's open
after the signal day; first stop 2 x ATR(14) away (3-12%); no fixed target: a trailing stop
3 x ATR (4-20%) behind the best close since entry; out after 60 trading days at the latest.
The moves after 5 / 10 / 20 trading days are kept as well, compared with the index of the
stock's size (large: Nifty 100, mid: Nifty Midcap 100, small: Nifty 500). Rows are never
edited by users; only the nightly job fills their results.
"""

import json
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from backend.analytics.indicators.trend import atr
from backend.db.models import (
    BoardDay,
    BoardRow,
    IndexMember,
    Instrument,
    JournalChange,
    JournalEntry,
    utcnow,
)
from backend.services import candles, series
from backend.services.indices import BY_SYMBOL as INDEX_DEFS
from backend.services.indices import INDICES
from backend.services.series import Bar

RULE_VERSION = 2
TOP = {"bull": 20, "bear": 10}
MIN_SCORE = 40
HORIZONS = (5, 10, 20)
MAX_HOLD = 60
STOP_ATR, STOP_MIN, STOP_MAX = Decimal(2), Decimal(3), Decimal(12)
TRAIL_ATR, TRAIL_MIN, TRAIL_MAX = Decimal(3), Decimal(4), Decimal(20)
DEFAULT_ATR = Decimal("2.5")  # when there are too few candles to measure it
MOOD_SMA = 50
MOOD_LOOKBACK = 20
LARGE = ("NIFTY50", "NIFTYNXT50")
SECTORS = tuple(i.symbol for i in INDICES if i.kind == "sector")
TWO = Decimal("0.01")
PRELOAD = 40  # stocks whose daily candles are read in one query


def _day(b: Bar) -> date:
    return series.ist(b.ts).date()


def _bp(price: int, base: int) -> int:
    return round((price - base) * 10000 / base) if base else 0


def market_mood(nifty: list[Bar], day: date) -> str:
    """ "up": Nifty above its 50-day average and higher than 20 days ago; "down": both the
    other way; else "sideways"."""
    upto = [b for b in nifty if _day(b) <= day]
    if len(upto) < MOOD_SMA:
        return ""
    close = upto[-1].c
    sma = sum(b.c for b in upto[-MOOD_SMA:]) / MOOD_SMA
    change = close - upto[-MOOD_LOOKBACK - 1].c
    if close > sma and change > 0:
        return "up"
    if close < sma and change < 0:
        return "down"
    return "sideways"


def atr_pct(bars: list[Bar], day: date) -> Decimal:
    """ATR(14) on the signal day as % of that day's close."""
    upto = [b for b in bars if _day(b) <= day][-120:]
    if len(upto) < 15 or upto[-1].c <= 0:
        return DEFAULT_ATR
    a = atr([b.h for b in upto], [b.low for b in upto], [b.c for b in upto], 14)[-1]
    if a is None:
        return DEFAULT_ATR
    return (Decimal(repr(a)) / upto[-1].c * 100).quantize(TWO, ROUND_HALF_UP)


def _clamp(v: Decimal, lo: Decimal, hi: Decimal) -> Decimal:
    return max(lo, min(hi, v)).quantize(TWO, ROUND_HALF_UP)


def stop_pct(a: Decimal) -> Decimal:
    return _clamp(a * STOP_ATR, STOP_MIN, STOP_MAX)


def trail_pct(a: Decimal) -> Decimal:
    return _clamp(a * TRAIL_ATR, TRAIL_MIN, TRAIL_MAX)


@dataclass(frozen=True)
class Exit:
    day: date
    price: int
    reason: str  # STOP | TRAIL | TARGET | TIME
    held: int


def simulate_exit(
    after: list[Bar], side: str, sl: Decimal, trail: Decimal, target: Decimal | None
) -> Exit | None:
    """Stop / trailing stop / optional target from the first candle's open; None while open."""
    entry = Decimal(after[0].o)
    up = side == "bull"
    sign = 1 if up else -1
    first = entry * (1 - sign * sl / 100)
    stop = first
    best = entry
    tgt = None if target is None else entry * (1 + sign * target / 100)
    for i, b in enumerate(after[:MAX_HOLD]):
        o, h, lo, c = Decimal(b.o), Decimal(b.h), Decimal(b.low), Decimal(b.c)
        hit_stop = (lo <= stop) if up else (h >= stop)
        if hit_stop:  # checked before the target: the cautious order inside one candle
            gap = (o <= stop) if up else (o >= stop)
            price = o if gap else stop
            reason = "STOP" if stop == first else "TRAIL"
            return Exit(_day(b), int(price), reason, i + 1)
        if tgt is not None and ((h >= tgt) if up else (lo <= tgt)):
            gap = (o >= tgt) if up else (o <= tgt)
            return Exit(_day(b), int(o if gap else tgt), "TARGET", i + 1)
        best = max(best, c) if up else min(best, c)
        trailed = best * (1 - sign * trail / 100)
        stop = max(stop, trailed) if up else min(stop, trailed)
        if i == MAX_HOLD - 1:
            return Exit(_day(b), b.c, "TIME", i + 1)
    return None


@dataclass(frozen=True)
class Result:
    entry_day: date | None
    entry_price: int | None
    returns: dict[int, int | None]  # horizon -> bp
    bench: dict[int, int | None]
    max_up: int | None
    max_down: int | None
    exit: Exit | None
    status: str


def evaluate(
    bars: list[Bar],
    bench: list[Bar],
    side: str,
    day: date,
    sl: Decimal,
    trail: Decimal,
    target: Decimal | None = None,
) -> Result:
    after = [b for b in bars if _day(b) > day]
    if not after:
        return Result(None, None, {}, {}, None, None, None, "waiting")
    entry = after[0].o
    window = after[: max(HORIZONS)]
    bench_by_day = {_day(b): b for b in bench}
    b_entry = bench_by_day.get(_day(after[0]))
    returns: dict[int, int | None] = {}
    bret: dict[int, int | None] = {}
    for k in HORIZONS:
        if len(window) >= k:
            b = window[k - 1]
            returns[k] = _bp(b.c, entry)
            bb = bench_by_day.get(_day(b))
            bret[k] = _bp(bb.c, b_entry.o) if bb and b_entry else None
        else:
            returns[k] = bret[k] = None
    ex = simulate_exit(after, side, sl, trail, target)
    complete = len(after) >= max(HORIZONS) and ex is not None
    return Result(
        entry_day=_day(after[0]),
        entry_price=entry,
        returns=returns,
        bench=bret,
        max_up=_bp(max(b.h for b in window), entry),
        max_down=_bp(min(b.low for b in window), entry),
        exit=ex,
        status="done" if complete else "open",
    )


@dataclass(frozen=True)
class Context:
    cap: str
    bench: str
    sector: str


def members(db: Session, tokens: Iterable[str]) -> dict[str, set[str]]:
    """The index lists each stock is on."""
    out: dict[str, set[str]] = {}
    q = select(IndexMember.token, IndexMember.index_symbol)
    for token, symbol in db.execute(q.where(IndexMember.token.in_(set(tokens)))):
        out.setdefault(token, set()).add(symbol)
    return out


def context_of(member: set[str]) -> Context:
    """Size segment (and the index it is compared with) and sector index of a stock."""
    if member & set(LARGE):
        cap, bench = "large", "NIFTY100"
    elif "NIFTYMID100" in member:
        cap, bench = "mid", "NIFTYMID100"
    else:
        cap, bench = "small", "NIFTY500"
    sector = next((s for s in SECTORS if s in member), "")
    return Context(cap, bench, sector)


def context(db: Session, token: str) -> Context:
    return context_of(members(db, [token]).get(token, set()))


class _Bars:
    """Daily candles per token, loaded once per job."""

    def __init__(self, db: Session) -> None:
        self.db = db
        self.cache: dict[str, list[Bar]] = {}

    def preload(self, tokens: Iterable[str]) -> None:
        """Read these in a few queries: one per stock outgrew the job's time limit."""
        todo = sorted(set(tokens) - self.cache.keys())
        for i in range(0, len(todo), PRELOAD):
            chunk = todo[i : i + PRELOAD]
            _keep = candles.prefetch(self.db, chunk, ("1d",))  # the session holds weak refs
            for t in chunk:
                self.token(t)

    def token(self, token: str) -> list[Bar]:
        if token not in self.cache:
            self.cache[token] = candles.load(self.db, token, "1d") or []
        return self.cache[token]

    def index(self, symbol: str) -> list[Bar]:
        return self.token(INDEX_DEFS[symbol].token) if symbol in INDEX_DEFS else []


def _fill_context(e: JournalEntry, member: set[str], bars: _Bars, day: date) -> None:
    ctx = context_of(member)
    e.cap, e.bench, e.sector = ctx.cap, ctx.bench, ctx.sector
    e.mood = market_mood(bars.index(ctx.bench), day)
    e.sector_mood = market_mood(bars.index(ctx.sector), day) if ctx.sector else ""


def record_board(db: Session, day: date) -> int:
    """Copy the top rows of a finished board day into the journal (once per day)."""
    meta = db.get(BoardDay, day)
    if meta is None or not meta.done:
        return 0
    exists = db.scalar(
        select(JournalEntry.id)
        .where(JournalEntry.source == "system", JournalEntry.day == day)
        .limit(1)
    )
    if exists is not None:
        return 0
    found = {
        side: db.execute(
            select(BoardRow, Instrument)
            .join(Instrument, Instrument.token == BoardRow.token)
            .where(BoardRow.day == day, BoardRow.side == side, BoardRow.score >= MIN_SCORE)
            .order_by(BoardRow.score.desc(), Instrument.symbol)
            .limit(top)
        ).all()
        for side, top in TOP.items()
    }
    tokens = [row.token for rows in found.values() for row, _ in rows]
    member = members(db, tokens)
    bars = _Bars(db)
    bars.preload(tokens)
    added = 0
    for side, rows in found.items():
        for row, inst in rows:
            a = atr_pct(bars.token(row.token), day)
            e = JournalEntry(
                user_id=None,
                user_key=0,
                source="system",
                side=side,
                day=day,
                token=row.token,
                symbol=inst.symbol,
                score=row.score,
                strategies=json.dumps([sid for sid, _ in json.loads(row.hits)]),
                score_version=meta.score_version,
                rule_version=RULE_VERSION,
                signal_close=row.close,
                atr_pct=a,
                sl_pct=stop_pct(a),
                target_pct=None,
                trail_pct=trail_pct(a),
            )
            _fill_context(e, member.get(row.token, set()), bars, day)
            db.add(e)
            added += 1
    db.commit()
    return added


def add_manual(
    db: Session,
    user_id: int,
    inst: Instrument,
    side: str,
    sl_pct: Decimal | None,
    target_pct: Decimal | None,
    reason: str,
) -> JournalEntry:
    """A user's own pick, entered at the next open after the last stored candle. Without a
    stop-loss % the ATR stop is used; without a target the trailing stop decides the exit."""
    bars = _Bars(db)
    own = bars.token(inst.token)
    if not own:
        raise ValueError("This stock has no stored daily candles yet; open its page once first.")
    day = _day(own[-1])
    dup = db.scalar(
        select(JournalEntry.id).where(
            JournalEntry.source == "manual",
            JournalEntry.user_key == user_id,
            JournalEntry.day == day,
            JournalEntry.token == inst.token,
            JournalEntry.side == side,
        )
    )
    if dup is not None:
        raise ValueError("You already added this stock on this side for today.")
    a = atr_pct(own, day)
    entry = JournalEntry(
        user_id=user_id,
        user_key=user_id,
        source="manual",
        side=side,
        day=day,
        token=inst.token,
        symbol=inst.symbol,
        score=None,
        strategies="[]",
        reason=reason.strip()[:1000],
        score_version=None,
        rule_version=RULE_VERSION,
        signal_close=own[-1].c,
        atr_pct=a,
        sl_pct=sl_pct if sl_pct is not None else stop_pct(a),
        target_pct=target_pct,
        trail_pct=trail_pct(a),
    )
    _fill_context(entry, members(db, [inst.token]).get(inst.token, set()), bars, day)
    db.add(entry)
    db.commit()
    return entry


def fill(db: Session) -> int:
    """Nightly: results for every row that is not finished yet."""
    todo = list(db.scalars(select(JournalEntry).where(JournalEntry.status != "done")))
    if not todo:
        return 0
    bars = _Bars(db)
    benches = [INDEX_DEFS[e.bench].token for e in todo if e.bench in INDEX_DEFS]
    bars.preload([*(e.token for e in todo), *benches])
    changed: list[dict[str, object]] = []
    for e in todo:
        r = evaluate(
            bars.token(e.token),
            bars.index(e.bench),
            e.side,
            e.day,
            e.sl_pct,
            e.trail_pct,
            e.target_pct,
        )
        ex = r.exit
        new: dict[str, object] = {
            "entry_day": r.entry_day,
            "entry_price": r.entry_price,
            **{f"r{k}": r.returns.get(k) for k in HORIZONS},
            **{f"n{k}": r.bench.get(k) for k in HORIZONS},
            "max_up": r.max_up,
            "max_down": r.max_down,
            "exit_day": ex.day if ex else None,
            "exit_price": ex.price if ex else None,
            "exit_ret": _bp(ex.price, r.entry_price) if ex and r.entry_price else None,
            "exit_reason": ex.reason if ex else None,
            "held": ex.held if ex else None,
            "status": r.status,
        }
        if any(getattr(e, k) != v for k, v in new.items()):
            changed.append({"id": e.id, **new, "updated_at": utcnow()})
            db.expire(e)  # written below, all rows in one statement
    if changed:
        db.execute(update(JournalEntry), changed)
    db.commit()
    return len(todo)


def visible(db: Session, user_id: int) -> list[JournalEntry]:
    """System rows plus this user's own picks, newest first."""
    return list(
        db.scalars(
            select(JournalEntry)
            .where((JournalEntry.user_id.is_(None)) | (JournalEntry.user_id == user_id))
            .order_by(
                JournalEntry.day.desc(), JournalEntry.score.desc().nulls_last(), JournalEntry.symbol
            )
        )
    )


def changes(db: Session, user_id: int) -> list[JournalChange]:
    return list(
        db.scalars(
            select(JournalChange)
            .where(JournalChange.user_id == user_id)
            .order_by(JournalChange.created_at.desc(), JournalChange.id.desc())
        )
    )
