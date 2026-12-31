"""Backtest results in fno_backtests: one row per strategy (card, trades, skipped signals)."""

import json
import zlib
from collections import Counter
from dataclasses import asdict, dataclass, fields
from datetime import date, datetime
from decimal import Decimal
from typing import Any, get_type_hints

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.db.models import FnoBacktest, utcnow
from backend.fno.backtest.engine import Trade
from backend.fno.backtest.report import card, years
from backend.fno.backtest.strategy import Strategy

ENGINE_VERSION = 2  # bump when the engine's rules change
_TYPES = get_type_hints(Trade)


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


def _trade(d: dict[str, Any]) -> Trade:
    """A Trade back from its stored JSON."""
    out: dict[str, Any] = {}
    for f in fields(Trade):
        if f.name not in d:
            continue
        v, kind = d[f.name], _TYPES[f.name]
        out[f.name] = (
            Decimal(v) if kind is Decimal else date.fromisoformat(v) if kind is date else v
        )
    return Trade(**out)


def _fill(row: FnoBacktest, trades: list[Trade], skipped: Counter[str]) -> None:
    c = _plain(asdict(card(trades)))
    c["years"] = {y: _plain(asdict(m)) for y, m in years(trades).items()}
    row.card = json.dumps(c)
    row.trades = zlib.compress(json.dumps(_plain([asdict(t) for t in trades])).encode(), 9)
    row.skipped = json.dumps(dict(skipped))
    row.ran_at = utcnow()


def save(
    db: Session, s: Strategy, trades: list[Trade], skipped: Counter[str], days: list[date]
) -> FnoBacktest:
    """A full run: replaces the strategy's stored result."""
    row = db.get(FnoBacktest, s.key) or FnoBacktest(strategy=s.key)
    row.version = version(s)
    row.days = len(days)
    row.first_day, row.last_day = min(days), max(days)
    _fill(row, trades, skipped)
    db.add(row)
    db.commit()
    return row


def append(
    db: Session, s: Strategy, trades: list[Trade], skipped: Counter[str], days: list[date]
) -> bool:
    """Add newer days to a stored result (the nightly job). False: nothing to add to, the
    strategy has no result for its current rule and needs a full run."""
    row = db.get(FnoBacktest, s.key)
    if row is None or row.version != version(s):
        return False
    last = row.last_day
    new = [d for d in days if d > last]
    if not new and "years" in json.loads(row.card):
        return True
    # no new day but a card from before the yearly figures: written again with them
    old = Counter(json.loads(row.skipped))
    both = [_trade(t) for t in trades_of(row)] + [t for t in trades if t.day > last]
    row.days += len(new)
    row.last_day = max([last, *new])
    _fill(row, both, old + skipped if new else old)
    db.commit()
    return True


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
