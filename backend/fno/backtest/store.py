"""Backtest results in fno_backtests: one row per strategy (card, trades, skipped signals)."""

import json
import zlib
from collections import Counter
from dataclasses import asdict, dataclass
from datetime import date, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.db.models import FnoBacktest, utcnow
from backend.fno.backtest.engine import Trade
from backend.fno.backtest.report import TRAIN_END, card
from backend.fno.backtest.strategy import Strategy

ENGINE_VERSION = 2  # bump when the engine's rules change
CURVE_POINTS = 80


def _plain(v: Any) -> Any:
    if isinstance(v, Decimal | date):
        return str(v)
    if isinstance(v, dict):
        return {k: _plain(x) for k, x in v.items()}
    if isinstance(v, list | tuple):
        return [_plain(x) for x in v]
    return v


def version(s: Strategy) -> int:
    return ENGINE_VERSION * 1000 + s.version


def curve(trades: list[dict[str, Any]]) -> tuple[list[float], int | None]:
    """Running R total after each trade, thinned to about 80 points, and the point where the
    test years start (None: no test trade)."""
    run, pts, split = 0.0, [0.0], None
    end = TRAIN_END.isoformat()
    for i, t in enumerate(trades):
        run += float(t["r"])
        pts.append(round(run, 2))
        if split is None and t["day"] > end:
            split = i
    step = max(1, len(pts) // CURVE_POINTS)
    keep = pts[::step]
    if keep[-1] != pts[-1]:
        keep.append(pts[-1])
    return keep, None if split is None else split // step


def _card_json(trades: list[dict[str, Any]], c: dict[str, Any]) -> str:
    """The card with its curve, so the leaderboard never reads the trades."""
    c["curve"], c["split"] = curve(trades)
    return json.dumps(c)


def save(
    db: Session, s: Strategy, trades: list[Trade], skipped: Counter[str], days: list[date]
) -> FnoBacktest:
    plain = _plain([asdict(t) for t in trades])
    row = db.get(FnoBacktest, s.key) or FnoBacktest(strategy=s.key)
    row.version = version(s)
    row.days = len(days)
    row.first_day, row.last_day = min(days), max(days)
    row.card = _card_json(plain, _plain(asdict(card(trades))))
    row.trades = zlib.compress(json.dumps(plain).encode(), 9)
    row.skipped = json.dumps(dict(skipped))
    row.ran_at = utcnow()
    db.add(row)
    db.commit()
    return row


@dataclass(frozen=True)
class CardRow:
    """A stored result without its trades (the big column, ~45 KB a strategy)."""

    strategy: str
    version: int
    days: int
    first_day: date
    last_day: date
    card: dict[str, Any]
    skipped: dict[str, int]
    ran_at: datetime


def card_rows(db: Session) -> dict[str, CardRow]:
    q = select(
        FnoBacktest.strategy,
        FnoBacktest.version,
        FnoBacktest.days,
        FnoBacktest.first_day,
        FnoBacktest.last_day,
        FnoBacktest.card,
        FnoBacktest.skipped,
        FnoBacktest.ran_at,
    )
    return {
        r.strategy: CardRow(
            r.strategy,
            r.version,
            r.days,
            r.first_day,
            r.last_day,
            json.loads(r.card),
            json.loads(r.skipped),
            r.ran_at,
        )
        for r in db.execute(q)
    }


_TRADES: dict[str, tuple[datetime, list[dict[str, Any]]]] = {}


def trades_by_key(db: Session, keys: list[str] | None = None) -> dict[str, list[dict[str, Any]]]:
    """Trades per strategy, kept in memory: the database is asked only when a strategy is new
    to this server or its backtest ran again (ran_at changed), else just for the run times."""
    q = select(FnoBacktest.strategy, FnoBacktest.ran_at)
    if keys is not None:
        q = q.where(FnoBacktest.strategy.in_(keys))
    stamps = {k: at for k, at in db.execute(q)}
    stale = [k for k, at in stamps.items() if (hit := _TRADES.get(k)) is None or hit[0] != at]
    if stale:
        fetch = select(FnoBacktest.strategy, FnoBacktest.ran_at, FnoBacktest.trades).where(
            FnoBacktest.strategy.in_(stale)
        )
        for k, at, blob in db.execute(fetch):
            _TRADES[k] = (at, json.loads(zlib.decompress(blob)))
    return {k: _TRADES[k][1] for k in stamps if k in _TRADES}


def clear_cache() -> None:
    _TRADES.clear()


def add_curves(db: Session) -> int:
    """One-off: put the curve into cards saved before it was stored there."""
    done = 0
    for k, row in card_rows(db).items():
        if "curve" in row.card:
            continue
        full = db.get(FnoBacktest, k)
        if full is None:
            continue
        full.card = _card_json(trades_of(full), row.card)
        done += 1
    db.commit()
    return done


def cards(db: Session) -> dict[str, tuple[int, dict[str, Any]]]:
    """Each strategy's stored version and report card, without the trades (the big column)."""
    q = select(FnoBacktest.strategy, FnoBacktest.version, FnoBacktest.card)
    return {k: (v, json.loads(c)) for k, v, c in db.execute(q)}


def current_cards(db: Session, by_key: dict[str, Strategy]) -> dict[str, dict[str, Any]]:
    """The report cards that still match their strategy's rule (others are outdated)."""
    return {k: c for k, (v, c) in cards(db).items() if k in by_key and v == version(by_key[k])}


def trades_of(row: FnoBacktest) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = json.loads(zlib.decompress(row.trades))
    return out
