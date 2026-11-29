"""Candlestick scans.

Nightly (inside the Signal Board batch, on the same candles): patterns completed on the board day
("confirmed") and patterns from the day before that the board day broke out of ("triggered").
It also keeps each stock's last TAIL_BARS daily candles as a small series, so the live scan can
check today's still-open candle ("forming") for the whole Nifty 500 in one query plus quotes.
When NSE's delivery file comes after the scan, `remeasure` fills that day's delivery check later.
"""

import time
from collections.abc import Callable
from datetime import date, datetime
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from backend.analytics.patterns.confirm import Confirmer, Values
from backend.analytics.patterns.shapes import Bars
from backend.analytics.patterns.stats import Hit, scan, state
from backend.db.models import (
    CandleSeries,
    Instrument,
    PatternHit,
    PatternSignal,
    Watchlist,
    WatchlistItem,
)
from backend.integrations.angel import QUOTE_BATCH, AngelClient
from backend.services import candles, delivery, holidays, series
from backend.services.indices import BY_SYMBOL

LOOKBACK = 60  # candles: enough for the trend and averages the rules use
TAIL = "1d_tail"  # candle_series interval for the last daily candles
TAIL_BARS = 80
CONFIRM_BARS = 300  # candles for the confirmations (200-day average, 60-day support)
NIFTY = BY_SYMBOL["NIFTY50"].token


def to_bars(bars: list[series.Bar]) -> Bars:
    return Bars(
        [b.o / 100 for b in bars],
        [b.h / 100 for b in bars],
        [b.low / 100 for b in bars],
        [b.c / 100 for b in bars],
    )


def _found(bars: list[series.Bar]) -> list[tuple[Hit, str]]:
    """(hit, state) on the last candle, one per pattern; hit indexes are in bars[-LOOKBACK:]."""
    b = to_bars(bars[-LOOKBACK:])
    last = len(b) - 1
    out: dict[str, tuple[Hit, str]] = {}
    for h in scan(b, start=last - 1):
        if h.end == last:
            out[h.pattern] = (h, "confirmed")  # today's hit wins over yesterday's
        elif state(b, h) == "triggered":
            out.setdefault(h.pattern, (h, "triggered"))
    return list(out.values())


def find(bars: list[series.Bar]) -> list[tuple[str, str, str]]:
    """(pattern, side, state) on the last candle, one row per pattern."""
    return [(h.pattern, h.side, st) for h, st in _found(bars)]


def market_closes(db: Session) -> list[tuple[date, float]]:
    """Nifty 50 daily closes, for the market confirmation."""
    return [(series.ist(b.ts).date(), b.c / 100) for b in candles.load(db, NIFTY, "1d") or []]


def confirmer(
    db: Session, token: str, bars: list[series.Bar], market: list[tuple[date, float]]
) -> Confirmer:
    return Confirmer(
        to_bars(bars),
        [float(b.v) for b in bars],
        [series.ist(b.ts).date() for b in bars],
        [(p.day, p.qty, p.pct_bp) for p in delivery.load(db, token)],
        market,
    )


def save(
    db: Session,
    day: date,
    token: str,
    bars: list[series.Bar],
    market: list[tuple[date, float]] | None = None,
) -> int:
    db.execute(delete(PatternHit).where(PatternHit.day == day, PatternHit.token == token))
    candles.save(db, token, TAIL, bars[-TAIL_BARS:])
    found = _measured(db, token, bars, market)
    db.add_all(
        PatternHit(day=day, token=token, pattern=h.pattern, side=h.side, state=st, checks=checks)
        for h, st, checks in found
    )
    return len(found)


def _measured(
    db: Session, token: str, bars: list[series.Bar], market: list[tuple[date, float]] | None
) -> list[tuple[Hit, str, str]]:
    """(hit, state, checks JSON) on the last candle."""
    found = _found(bars)
    if not found:
        return []
    window = bars[-CONFIRM_BARS:]
    shift = len(window) - min(len(bars), LOOKBACK)  # hit index -> index in window
    c = confirmer(db, token, window, market_closes(db) if market is None else market)
    return [
        (h, st, c.measure(Hit(h.pattern, h.start + shift, h.end + shift, h.side)).dumps())
        for h, st in found
    ]


def _no_delivery(checks: str | None) -> bool:
    v = Values.loads(checks)
    return v is not None and v.delivery_pct is None


def remeasure(
    db: Session,
    day: date,
    cursor: str | None,
    budget_s: float,
    clock: Callable[[], float] = time.monotonic,
) -> tuple[int, str | None, bool, int]:
    """Measure `day`'s checks again for stocks whose delivery figure was missing at scan time
    (NSE's file came later), and the Pattern Journal's copy of them. Batched by token: returns
    (stocks done, last token, done, stocks left). Hits stay as they are; only checks change."""
    hits = [
        h
        for h in db.scalars(
            select(PatternHit).where(PatternHit.day == day).order_by(PatternHit.token)
        )
        if _no_delivery(h.checks) and (cursor is None or h.token > cursor)
    ]
    todo = sorted({h.token for h in hits})
    if not todo:
        return 0, cursor, True, 0
    market = market_closes(db)
    start = clock()
    n, last = 0, cursor
    for token in todo:
        if n and clock() - start > budget_s:
            break
        n, last = n + 1, token
        bars = [b for b in candles.load(db, token, "1d") or [] if series.ist(b.ts).date() <= day]
        if not bars or series.ist(bars[-1].ts).date() != day:
            continue
        fresh = {h.pattern: checks for h, _, checks in _measured(db, token, bars, market)}
        for row in (h for h in hits if h.token == token):
            new = fresh.get(row.pattern)
            if new is None or new == row.checks:
                continue
            formed = holidays.previous_trading_day(day) if row.state == "triggered" else day
            for sig in db.scalars(
                select(PatternSignal).where(
                    PatternSignal.token == token,
                    PatternSignal.pattern == row.pattern,
                    PatternSignal.formed == formed,
                    PatternSignal.checks == row.checks,
                )
            ):
                sig.checks = new
            row.checks = new
    db.commit()
    left = len(todo) - n
    return n, last, left == 0, left


def purge(db: Session, before: date) -> None:
    db.execute(delete(PatternHit).where(PatternHit.day < before))


def latest_day(db: Session) -> date | None:
    return db.scalar(select(PatternHit.day).order_by(PatternHit.day.desc()).limit(1))


def for_day(db: Session, day: date) -> list[tuple[PatternHit, Instrument]]:
    return list(
        db.execute(
            select(PatternHit, Instrument)
            .join(Instrument, Instrument.token == PatternHit.token)
            .where(PatternHit.day == day)
            .order_by(Instrument.symbol, PatternHit.pattern)
        )
        .tuples()
        .all()
    )


def watchlist_hits(db: Session, user_id: int, day: date) -> list[tuple[PatternHit, Instrument]]:
    tokens = set(
        db.scalars(
            select(WatchlistItem.token)
            .join(Watchlist, Watchlist.id == WatchlistItem.watchlist_id)
            .where(Watchlist.user_id == user_id)
        )
    )
    return [(h, i) for h, i in for_day(db, day) if h.token in tokens]


def recent_days(db: Session, n: int = 3) -> list[date]:
    q = select(PatternHit.day).distinct().order_by(PatternHit.day.desc()).limit(n)
    return list(db.scalars(q))


def for_days(db: Session, days: list[date]) -> list[tuple[PatternHit, Instrument]]:
    if not days:
        return []
    return list(
        db.execute(
            select(PatternHit, Instrument)
            .join(Instrument, Instrument.token == PatternHit.token)
            .where(PatternHit.day.in_(days))
            .order_by(PatternHit.day.desc(), Instrument.symbol, PatternHit.pattern)
        )
        .tuples()
        .all()
    )


def tails(db: Session, tokens: list[str]) -> dict[str, list[series.Bar]]:
    rows = db.execute(
        select(CandleSeries.token, CandleSeries.data).where(
            CandleSeries.interval == TAIL, CandleSeries.token.in_(tokens)
        )
    ).all()
    return {t: series.decode(d) for t, d in rows}


def _paise(v: Any) -> int | None:
    try:
        return series.to_paise(v)
    except (ArithmeticError, ValueError, TypeError):
        return None


def forming(
    client: AngelClient, insts: list[Instrument], tail: dict[str, list[series.Bar]], now: datetime
) -> list[tuple[Instrument, str, str]]:
    """(stock, pattern, side) for patterns today's candle completes if it closed at the last
    price. Needs the stored tail to end before today (the nightly scan has not run yet)."""
    day_ts = series.day_start_ts(int(now.timestamp()))
    ready = [i for i in insts if (t := tail.get(i.token)) and t[-1].ts < day_ts]
    by_token = {i.token: i for i in ready}
    tokens = list(by_token)
    out: list[tuple[Instrument, str, str]] = []
    for start in range(0, len(tokens), QUOTE_BATCH):
        for q in client.quotes_ohlc("NSE", tokens[start : start + QUOTE_BATCH]):
            inst = by_token.get(str(q.get("symbolToken", "")))
            o, h, lo, c = (_paise(q.get(k)) for k in ("open", "high", "low", "ltp"))
            if inst is None or o is None or h is None or lo is None or c is None or o <= 0:
                continue
            bars = [*tail[inst.token][-LOOKBACK:], series.Bar(day_ts, o, h, lo, c, 0)]
            b = to_bars(bars)
            out.extend((inst, hit.pattern, hit.side) for hit in scan(b, start=len(b) - 1))
    return out
