"""Dated index member lists, recorded from the monthly instrument job onward."""

import json
from datetime import date

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from backend.db.models import IndexSnapshot


def record(db: Session, members: dict[str, list[str]], today: date) -> int:
    """Store each index's list when it differs from the last stored one; returns rows written."""
    written = 0
    for index, symbols in members.items():
        now = sorted({s.upper() for s in symbols})
        if not now:
            continue
        last = db.scalar(
            select(IndexSnapshot)
            .where(IndexSnapshot.index_symbol == index)
            .order_by(IndexSnapshot.as_of.desc())
            .limit(1)
        )
        if last is not None and json.loads(last.symbols) == now:
            continue
        if last is not None and last.as_of == today:
            last.symbols = json.dumps(now)
        else:
            db.add(IndexSnapshot(index_symbol=index, as_of=today, symbols=json.dumps(now)))
        written += 1
    db.commit()
    return written


def members_at(db: Session, index: str, day: date) -> tuple[date, list[str]] | None:
    """The list in force on `day` (latest snapshot on or before it), if one was recorded."""
    row = db.scalar(
        select(IndexSnapshot)
        .where(IndexSnapshot.index_symbol == index, IndexSnapshot.as_of <= day)
        .order_by(IndexSnapshot.as_of.desc())
        .limit(1)
    )
    return None if row is None else (row.as_of, json.loads(row.symbols))


def recorded_since(db: Session, index: str) -> date | None:
    return db.scalar(
        select(func.min(IndexSnapshot.as_of)).where(IndexSnapshot.index_symbol == index)
    )
