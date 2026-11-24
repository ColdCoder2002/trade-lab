"""Signal Journal: the forward test of the Signal Board (and of the user's own picks).

Rule v1, the same for every row so results compare: entry at the next session's open after
the signal day, stop-loss 5% and target 10% from the entry, results after 5 / 10 / 20 trading
days. Rows are never edited by users; only the nightly job fills their results.
"""

import json
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.db.models import BoardDay, BoardRow, Instrument, JournalChange, JournalEntry, utcnow
from backend.services import candles, series
from backend.services.indices import BY_SYMBOL as INDEX_DEFS
from backend.services.series import Bar

RULE_VERSION = 1
SL_PCT = Decimal(5)
TARGET_PCT = Decimal(10)
TOP = {"bull": 20, "bear": 10}
MIN_SCORE = 40
HORIZONS = (5, 10, 20)
MOOD_SMA = 50
MOOD_LOOKBACK = 20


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


@dataclass(frozen=True)
class Result:
    entry_day: date | None
    entry_price: int | None
    returns: dict[int, int | None]  # horizon -> bp
    nifty: dict[int, int | None]
    max_up: int | None
    max_down: int | None
    first_hit: str | None
    first_hit_day: date | None
    status: str


def evaluate(
    bars: list[Bar], nifty: list[Bar], side: str, day: date, sl_pct: Decimal, target_pct: Decimal
) -> Result:
    after = [b for b in bars if _day(b) > day]
    if not after:
        return Result(None, None, {}, {}, None, None, None, None, "waiting")
    entry = after[0].o
    window = after[: max(HORIZONS)]
    nifty_by_day = {_day(b): b for b in nifty}
    n_entry = nifty_by_day.get(_day(after[0]))
    returns: dict[int, int | None] = {}
    nret: dict[int, int | None] = {}
    for k in HORIZONS:
        if len(window) >= k:
            b = window[k - 1]
            returns[k] = _bp(b.c, entry)
            nb = nifty_by_day.get(_day(b))
            nret[k] = _bp(nb.c, n_entry.o) if nb and n_entry else None
        else:
            returns[k] = nret[k] = None
    sl_frac, tgt_frac = sl_pct / 100, target_pct / 100
    hit = hit_day = None
    for b in window:
        if side == "bull":
            stop, target = entry * (1 - sl_frac), entry * (1 + tgt_frac)
            sl_hit, tgt_hit = b.low <= stop, b.h >= target
        else:
            stop, target = entry * (1 + sl_frac), entry * (1 - tgt_frac)
            sl_hit, tgt_hit = b.h >= stop, b.low <= target
        if sl_hit or tgt_hit:
            hit = "SL" if sl_hit else "TARGET"  # both in one candle: assume the stop first
            hit_day = _day(b)
            break
    return Result(
        entry_day=_day(after[0]),
        entry_price=entry,
        returns=returns,
        nifty=nret,
        max_up=_bp(max(b.h for b in window), entry),
        max_down=_bp(min(b.low for b in window), entry),
        first_hit=hit,
        first_hit_day=hit_day,
        status="done" if len(window) >= max(HORIZONS) else "open",
    )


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
    nifty = candles.load(db, INDEX_DEFS["NIFTY50"].token, "1d") or []
    mood = market_mood(nifty, day)
    added = 0
    for side, top in TOP.items():
        found = db.execute(
            select(BoardRow, Instrument)
            .join(Instrument, Instrument.token == BoardRow.token)
            .where(BoardRow.day == day, BoardRow.side == side, BoardRow.score >= MIN_SCORE)
            .order_by(BoardRow.score.desc(), Instrument.symbol)
            .limit(top)
        )
        for row, inst in found:
            db.add(
                JournalEntry(
                    user_id=None,
                    user_key=0,
                    source="system",
                    side=side,
                    day=day,
                    token=row.token,
                    symbol=inst.symbol,
                    score=row.score,
                    strategies=json.dumps([sid for sid, _ in json.loads(row.hits)]),
                    mood=mood,
                    score_version=meta.score_version,
                    rule_version=RULE_VERSION,
                    signal_close=row.close,
                    sl_pct=SL_PCT,
                    target_pct=TARGET_PCT,
                )
            )
            added += 1
    db.commit()
    return added


def add_manual(
    db: Session,
    user_id: int,
    inst: Instrument,
    side: str,
    sl_pct: Decimal,
    target_pct: Decimal,
    reason: str,
) -> JournalEntry:
    """A user's own pick, entered at the next open after the last stored candle."""
    bars = candles.load(db, inst.token, "1d") or []
    if not bars:
        raise ValueError("This stock has no stored daily candles yet; open its page once first.")
    day = _day(bars[-1])
    nifty = candles.load(db, INDEX_DEFS["NIFTY50"].token, "1d") or []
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
        mood=market_mood(nifty, day),
        score_version=None,
        rule_version=RULE_VERSION,
        signal_close=bars[-1].c,
        sl_pct=sl_pct,
        target_pct=target_pct,
    )
    db.add(entry)
    db.commit()
    return entry


def fill(db: Session) -> int:
    """Nightly: results for every row that is not finished yet."""
    todo = list(db.scalars(select(JournalEntry).where(JournalEntry.status != "done")))
    if not todo:
        return 0
    nifty = candles.load(db, INDEX_DEFS["NIFTY50"].token, "1d") or []
    cache: dict[str, list[Bar]] = {}
    for e in todo:
        if e.token not in cache:
            cache[e.token] = candles.load(db, e.token, "1d") or []
        r = evaluate(cache[e.token], nifty, e.side, e.day, e.sl_pct, e.target_pct)
        e.entry_day, e.entry_price = r.entry_day, r.entry_price
        e.r5, e.r10, e.r20 = (r.returns.get(k) for k in HORIZONS)
        e.n5, e.n10, e.n20 = (r.nifty.get(k) for k in HORIZONS)
        e.max_up, e.max_down = r.max_up, r.max_down
        e.first_hit, e.first_hit_day = r.first_hit, r.first_hit_day
        e.status = r.status
        e.updated_at = utcnow()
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
