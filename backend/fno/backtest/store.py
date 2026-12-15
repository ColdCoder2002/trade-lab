"""Backtest results in fno_backtests: one row per strategy (card, trades, skipped signals)."""

import json
import zlib
from collections import Counter
from dataclasses import asdict
from datetime import date
from decimal import Decimal
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.db.models import FnoBacktest, utcnow
from backend.fno.backtest.engine import Trade
from backend.fno.backtest.report import card
from backend.fno.backtest.strategy import Strategy

ENGINE_VERSION = 2  # bump when the engine's rules change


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


def save(
    db: Session, s: Strategy, trades: list[Trade], skipped: Counter[str], days: list[date]
) -> FnoBacktest:
    blob = zlib.compress(json.dumps(_plain([asdict(t) for t in trades])).encode(), 9)
    row = db.get(FnoBacktest, s.key) or FnoBacktest(strategy=s.key)
    row.version = version(s)
    row.days = len(days)
    row.first_day, row.last_day = min(days), max(days)
    row.card = json.dumps(_plain(asdict(card(trades))))
    row.trades = blob
    row.skipped = json.dumps(dict(skipped))
    row.ran_at = utcnow()
    db.add(row)
    db.commit()
    return row


def rows(db: Session) -> list[FnoBacktest]:
    return list(db.scalars(select(FnoBacktest)))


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
