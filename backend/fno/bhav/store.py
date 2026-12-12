"""Stored bhavcopy days (fno_bhav_days): one zlib JSON record per day, ~2.5 KB."""

import json
import zlib
from datetime import date
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from backend.db.models import FnoBhavDay, utcnow


def save(db: Session, records: list[dict[str, Any]]) -> int:
    for rec in records:
        day = date.fromisoformat(rec["day"])
        blob = zlib.compress(json.dumps(rec, separators=(",", ":")).encode(), 9)
        row = db.get(FnoBhavDay, day)
        if row is None:
            db.add(FnoBhavDay(day=day, payload=blob, built_at=utcnow()))
        else:
            row.payload, row.built_at = blob, utcnow()
    db.commit()
    return len(records)


def stored(db: Session, start: date, end: date) -> list[date]:
    q = select(FnoBhavDay.day).where(FnoBhavDay.day >= start, FnoBhavDay.day <= end)
    return sorted(db.scalars(q))


def get(db: Session, day: date) -> dict[str, Any] | None:
    row = db.get(FnoBhavDay, day)
    return json.loads(zlib.decompress(row.payload)) if row else None


def before(db: Session, day: date) -> dict[str, Any] | None:
    """The newest stored day before `day` (for yesterday's closes)."""
    d = db.scalar(
        select(FnoBhavDay.day).where(FnoBhavDay.day < day).order_by(FnoBhavDay.day.desc()).limit(1)
    )
    return get(db, d) if d else None


def first(db: Session) -> date | None:
    return db.scalar(select(func.min(FnoBhavDay.day)))
