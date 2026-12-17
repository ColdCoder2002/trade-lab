"""Instrument lookups and the instrument master sync."""

import time
from collections.abc import Callable, Iterable
from dataclasses import dataclass

from sqlalchemy import case, delete, func, or_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from backend.db.models import IndexMember, Instrument, utcnow
from backend.services.indices import INDICES

EXCHANGE = "NSE"


@dataclass(frozen=True)
class MasterItem:
    token: str
    symbol: str
    name: str
    kind: str  # "EQ" | "INDEX"
    industry: str = ""


def by_symbol(db: Session, symbol: str) -> Instrument | None:
    return db.scalar(select(Instrument).where(Instrument.symbol == symbol.strip().upper()))


def by_tokens(db: Session, tokens: Iterable[str]) -> dict[str, Instrument]:
    toks = list(set(tokens))
    if not toks:
        return {}
    return {i.token: i for i in db.scalars(select(Instrument).where(Instrument.token.in_(toks)))}


def members(db: Session, index_symbol: str) -> list[Instrument]:
    q = (
        select(Instrument)
        .join(IndexMember, IndexMember.token == Instrument.token)
        .where(IndexMember.index_symbol == index_symbol)
        .order_by(Instrument.symbol)
    )
    return list(db.scalars(q))


def member_counts(db: Session) -> dict[str, int]:
    q = select(IndexMember.index_symbol, func.count()).group_by(IndexMember.index_symbol)
    return {sym: int(n) for sym, n in db.execute(q).all()}


def memberships(db: Session, token: str) -> list[str]:
    q = select(IndexMember.index_symbol).where(IndexMember.token == token)
    return sorted(db.scalars(q))


def _preload_tokens(db: Session) -> list[str]:
    """Index members plus the indices themselves, in a stable order."""
    toks = set(db.scalars(select(IndexMember.token)))
    toks |= {i.token for i in INDICES}
    known = set(db.scalars(select(Instrument.token).where(Instrument.token.in_(toks))))
    return sorted(known)


# read by every batch of the nightly jobs; index membership changes a few times a year
_KEPT: dict[str, tuple[float, object]] = {}
KEEP_S = 30 * 60


def _kept[T](key: str, ttl: float, load: Callable[[], T]) -> T:
    hit = _KEPT.get(key)
    if hit is not None and time.monotonic() - hit[0] < ttl:
        return hit[1]  # type: ignore[return-value]
    value = load()
    _KEPT[key] = (time.monotonic(), value)
    return value


def preload_tokens(db: Session) -> list[str]:
    """Index members plus the indices themselves, in a stable order (kept 30 min)."""
    return list(_kept("preload", KEEP_S, lambda: _preload_tokens(db)))


def name_map(db: Session) -> dict[str, str]:
    """symbol -> name of every instrument (kept 6 h: the list changes once a day)."""
    return dict(
        _kept(
            "names",
            6 * 3600,
            lambda: dict(db.execute(select(Instrument.symbol, Instrument.name)).tuples().all()),
        )
    )


def forget() -> None:
    _KEPT.clear()


def search(db: Session, query: str, limit: int = 20) -> list[Instrument]:
    q = " ".join(query.upper().split())
    if not q:
        return []
    # every word must appear in the symbol or the name, in any order ("burmah bombay" finds BBTC)
    words = [
        or_(Instrument.symbol.like(f"%{w}%"), func.upper(Instrument.name).like(f"%{w}%"))
        for w in q.split()[:5]
    ]
    in_index = select(IndexMember.token).scalar_subquery()
    rank = case(
        (Instrument.symbol == q, 0),
        (Instrument.symbol.like(f"{q}%"), 1),
        (func.upper(Instrument.name).like(f"{q}%"), 2),
        else_=3,
    )
    preload = case((Instrument.kind == "INDEX", 0), (Instrument.token.in_(in_index), 1), else_=2)
    stmt = select(Instrument).where(*words).order_by(rank, preload, Instrument.symbol).limit(limit)
    return list(db.scalars(stmt))


def replace_master(
    db: Session, items: list[MasterItem], index_members: dict[str, list[str]]
) -> int:
    """Upsert all instruments and replace index member lists (members given as symbols)."""
    forget()
    now = utcnow()
    rows = [
        {
            "token": i.token,
            "symbol": i.symbol.upper(),
            "name": i.name,
            "kind": i.kind,
            "industry": i.industry,
            "updated_at": now,
        }
        for i in items
    ]
    dialect = db.get_bind().dialect.name
    insert = pg_insert if dialect == "postgresql" else sqlite_insert
    # free symbols that moved to a new token (e.g. after a corporate action)
    tokens = {r["token"] for r in rows}
    symbols = {r["symbol"] for r in rows}
    db.execute(
        delete(Instrument).where(Instrument.symbol.in_(symbols), Instrument.token.not_in(tokens))
    )
    for start in range(0, len(rows), 1000):
        stmt = insert(Instrument).values(rows[start : start + 1000])
        db.execute(
            stmt.on_conflict_do_update(
                index_elements=["token"],
                set_={
                    c: stmt.excluded[c]
                    for c in ("symbol", "name", "kind", "industry", "updated_at")
                },
            )
        )
    by_sym = {r["symbol"]: r["token"] for r in rows}
    db.execute(delete(IndexMember))
    member_rows = [
        {"index_symbol": idx, "token": by_sym[s.upper()]}
        for idx, syms in index_members.items()
        for s in syms
        if s.upper() in by_sym
    ]
    if member_rows:
        db.execute(insert(IndexMember).values(member_rows).on_conflict_do_nothing())
    db.commit()
    return len(rows)
