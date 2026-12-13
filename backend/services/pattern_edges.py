"""Weekly: which bullish patterns made money on each stock (analytics/patterns/edge), stored one
row per stock; read by the Pattern Lab, the patterns list and the alerts."""

import json
import time
from collections.abc import Callable, Iterable
from datetime import datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from backend.analytics.patterns.edge import EDGE_VERSION, Edge, EdgeSet, edges
from backend.analytics.patterns.shapes import Bars
from backend.db.models import PatternEdge, utcnow
from backend.services import candles, series
from backend.services.board import BatchResult, _after, stock_tokens

MIN_BARS = 250  # about a year of daily candles


def bars_of(rows: list[series.Bar]) -> Bars:
    return Bars(
        [b.o / 100 for b in rows],
        [b.h / 100 for b in rows],
        [b.low / 100 for b in rows],
        [b.c / 100 for b in rows],
    )


def dumps(e: EdgeSet) -> str:
    rows = [
        [
            x.pattern,
            x.trades,
            x.wins,
            x.avg,
            x.avg_win,
            x.avg_loss,
            x.profit_factor,
            x.recent_trades,
            x.recent_avg,
            x.beats,
            x.score,
            x.rank,
            ",".join(x.fails),
        ]
        for x in e.edges
    ]
    doc = {"v": EDGE_VERSION, "base": e.baseline, "base_n": e.baseline_trades, "rows": rows}
    return json.dumps(doc, separators=(",", ":"))


def loads(text: str) -> EdgeSet | None:
    """None for rows of an older version (they are recomputed by the next run)."""
    doc = json.loads(text)
    if doc.get("v") != EDGE_VERSION:
        return None
    out = []
    for p, n, w, avg, aw, al, pf, rn, ravg, beats, score, rank, fails in doc["rows"]:
        out.append(
            Edge(
                pattern=p,
                trades=n,
                wins=w,
                avg=avg,
                avg_win=aw,
                avg_loss=al,
                profit_factor=pf,
                recent_trades=rn,
                recent_avg=ravg,
                beats=beats,
                fails=tuple(f for f in fails.split(",") if f),
                score=score,
                rank=rank,
            )
        )
    return EdgeSet(doc["base"], doc["base_n"], out)


def edges_batch(
    db: Session,
    cursor: str | None,
    budget_s: float,
    clock: Callable[[], float] = time.monotonic,
) -> BatchResult:
    """The next stocks' edges, until the time budget is used (resume with next_cursor)."""
    start = clock()
    todo = _after(stock_tokens(db), cursor)
    done_n = 0
    last = cursor
    for token in todo:
        if done_n and clock() - start > budget_s:
            break
        rows = candles.load(db, token, "1d")
        last = token
        done_n += 1
        if not rows or len(rows) < MIN_BARS:
            continue
        e = edges(bars_of(rows), [b.ts for b in rows])
        row = db.get(PatternEdge, token) or PatternEdge(token=token)
        row.data = dumps(e)
        row.first_ts, row.last_ts, row.updated_at = rows[0].ts, rows[-1].ts, utcnow()
        db.merge(row)
        db.commit()
    remaining = len(todo) - done_n
    return BatchResult(done_n, last, remaining == 0, remaining)


def load(db: Session, token: str) -> tuple[EdgeSet, PatternEdge] | None:
    row = db.get(PatternEdge, token)
    if row is None:
        return None
    e = loads(row.data)
    return None if e is None else (e, row)


def tops(db: Session, tokens: Iterable[str]) -> dict[str, dict[str, Edge]]:
    """token -> {pattern: its edge} for the qualified top patterns of these stocks."""
    toks = list(set(tokens))
    if not toks:
        return {}
    out: dict[str, dict[str, Edge]] = {}
    for row in db.scalars(select(PatternEdge).where(PatternEdge.token.in_(toks))):
        e = loads(row.data)
        if e is not None:
            out[row.token] = {x.pattern: x for x in e.top}
    return out


STALE_AFTER = timedelta(days=8)  # refreshed every Sunday; a missed week is a problem


def health(db: Session, now: datetime | None = None) -> str | None:
    """Why there can be no top patterns (and so no pattern alerts), or None when fine."""
    n, newest = db.execute(select(func.count(), func.max(PatternEdge.updated_at))).one()
    if not n:
        return "no stock has its pattern record (the Pattern edges table is empty)"
    now = now or utcnow()
    if newest is not None and newest.tzinfo is None:
        newest = newest.replace(tzinfo=now.tzinfo)
    if newest is not None and now - newest > STALE_AFTER:
        return f"the stocks' pattern records are {(now - newest).days} days old"
    return None
