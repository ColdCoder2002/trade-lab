"""Delivery data: how many traded shares were actually delivered each day.

One compressed series per exchange + token (day, delivered qty, delivery % in basis points),
filled by `scripts/sync_delivery.py` (5-year backfill, then daily). Merging is by day, so
sending the same days again is harmless.
"""

import zlib
from array import array
from collections.abc import Iterable
from datetime import date
from typing import NamedTuple

from sqlalchemy import func, select
from sqlalchemy.orm import Session, defer
from sqlalchemy.orm.attributes import set_committed_value

from backend.db.models import DeliverySeries, Instrument, utcnow
from backend.services import blob_cache

_VERSION = 1
CACHE_KIND = "delivery"


class Point(NamedTuple):
    day: date
    qty: int  # delivered shares
    pct_bp: int  # delivered / traded, in basis points (6133 = 61.33%)


def encode(points: list[Point]) -> bytes:
    cols: list[array[int]] = [array("q") for _ in range(3)]
    prev = [0, 0, 0]
    for p in points:
        for i, v in enumerate((p.day.toordinal(), p.qty, p.pct_bp)):
            cols[i].append(v - prev[i])
            prev[i] = v
    body = b"".join(c.tobytes() for c in cols)
    return bytes([_VERSION]) + len(points).to_bytes(4, "big") + zlib.compress(body, 9)


def decode(blob: bytes) -> list[Point]:
    if blob[0] != _VERSION:
        raise ValueError(f"unknown delivery series version {blob[0]}")
    n = int.from_bytes(blob[1:5], "big")
    flat = array("q")
    flat.frombytes(zlib.decompress(blob[5:]))
    if len(flat) != 3 * n:
        raise ValueError("corrupt delivery series")
    cols: list[list[int]] = []
    for i in range(3):
        acc, col = 0, []
        for d in flat[i * n : (i + 1) * n]:
            acc += d
            col.append(acc)
        cols.append(col)
    return [Point(date.fromordinal(d), q, p) for d, q, p in zip(*cols, strict=True)]


def merge_points(old: Iterable[Point], new: Iterable[Point]) -> list[Point]:
    by_day = {p.day: p for p in old}
    by_day.update({p.day: p for p in new})
    return [by_day[d] for d in sorted(by_day)]


def save(db: Session, exchange: str, by_symbol: dict[str, list[Point]]) -> tuple[int, list[str]]:
    """Merge points into each stock's series. Returns (stocks saved, unknown symbols)."""
    syms = {s.upper() for s in by_symbol}
    tokens: dict[str, str] = {
        sym: token
        for sym, token in db.execute(
            select(Instrument.symbol, Instrument.token).where(
                Instrument.kind == "EQ", Instrument.symbol.in_(syms)
            )
        )
    }
    rows = _rows(db, exchange, list(tokens.values()))
    saved = 0
    for sym, pts in by_symbol.items():
        token = tokens.get(sym.upper())
        if token is None or not pts:
            continue
        row = rows.get(token)
        merged = merge_points(decode(row.data) if row else [], pts)
        blob = encode(merged)
        if row is not None and row.data == blob:
            continue  # resent days only: nothing new to write
        if row is None:
            row = DeliverySeries(exchange=exchange, token=token)
            db.add(row)
        row.data = blob
        row.count = len(merged)
        row.first_day = merged[0].day
        row.last_day = merged[-1].day
        row.updated_at = utcnow()
        blob_cache.put(CACHE_KIND, (exchange, token), row.updated_at, blob)
        saved += 1
    db.commit()
    return saved, sorted(s for s in syms if s not in tokens)


def _rows(db: Session, exchange: str, tokens: list[str]) -> dict[str, DeliverySeries]:
    """The stored rows of these stocks. On a job runner the blobs come from its disk copy
    while unchanged, and only the changed ones from the database."""
    q = select(DeliverySeries).where(
        DeliverySeries.exchange == exchange, DeliverySeries.token.in_(tokens)
    )
    if blob_cache.folder() is None:
        return {r.token: r for r in db.scalars(q)}
    rows = {r.token: r for r in db.scalars(q.options(defer(DeliverySeries.data)))}
    want: dict[str, DeliverySeries] = {}
    for r in rows.values():
        blob = blob_cache.get(CACHE_KIND, (exchange, r.token), r.updated_at)
        if blob is None:
            want[r.token] = r
        else:
            set_committed_value(r, "data", blob)
    if want:
        fetch = select(DeliverySeries.token, DeliverySeries.data).where(
            DeliverySeries.exchange == exchange, DeliverySeries.token.in_(want)
        )
        for token, blob in db.execute(fetch):
            r = want[token]
            set_committed_value(r, "data", blob)
            blob_cache.put(CACHE_KIND, (exchange, token), r.updated_at, blob)
    return rows


def load(db: Session, token: str, exchange: str = "NSE") -> list[Point]:
    row = db.get(DeliverySeries, (exchange, token))
    return decode(row.data) if row else []


def latest_day(db: Session) -> date | None:
    return db.scalar(select(func.max(DeliverySeries.last_day)))
