"""Nightly candlestick scan (runs inside the Signal Board batch, on the same candles):
patterns completed on the board day ("confirmed") and patterns from the day before that the
board day broke out of ("triggered")."""

from datetime import date

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from backend.analytics.patterns.shapes import Bars
from backend.analytics.patterns.stats import scan, state
from backend.db.models import Instrument, PatternHit, Watchlist, WatchlistItem
from backend.services import series

LOOKBACK = 60  # candles: enough for the trend and averages the rules use


def to_bars(bars: list[series.Bar]) -> Bars:
    return Bars(
        [b.o / 100 for b in bars],
        [b.h / 100 for b in bars],
        [b.low / 100 for b in bars],
        [b.c / 100 for b in bars],
    )


def find(bars: list[series.Bar]) -> list[tuple[str, str, str]]:
    """(pattern, side, state) on the last candle."""
    b = to_bars(bars[-LOOKBACK:])
    last = len(b) - 1
    out: list[tuple[str, str, str]] = []
    for h in scan(b, start=last - 1):
        if h.end == last:
            out.append((h.pattern, h.side, "confirmed"))
        elif state(b, h) == "triggered":
            out.append((h.pattern, h.side, "triggered"))
    return out


def save(db: Session, day: date, token: str, bars: list[series.Bar]) -> int:
    db.execute(delete(PatternHit).where(PatternHit.day == day, PatternHit.token == token))
    found = find(bars)
    db.add_all(PatternHit(day=day, token=token, pattern=p, side=s, state=st) for p, s, st in found)
    return len(found)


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
