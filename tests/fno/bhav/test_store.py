"""Stored bhavcopy days: a resent day replaces the old one and drops its packed sim day."""

from datetime import date

from sqlalchemy.orm import Session, sessionmaker

from backend.db.models import FnoSimDay
from backend.fno.bhav import store

DAY = date(2024, 12, 27)


def rec(lot: int) -> dict[str, object]:
    return {"v": 2, "day": DAY.isoformat(), "expiry": "2025-01-02", "lot": lot,
            "fut": [1.0, 1.0, 1.0, 1.0], "opts": []}  # fmt: skip


def test_resend_replaces_and_drops_the_packed_day(session_factory: sessionmaker[Session]) -> None:
    with session_factory() as db:
        store.save(db, [rec(25)])
        db.add(FnoSimDay(day=DAY, version=2, payload=b"x"))
        db.commit()
        store.save(db, [rec(75)])
        got = store.get(db, DAY)
        assert got is not None and got["lot"] == 75
        assert db.get(FnoSimDay, DAY) is None
        assert store.stored(db, DAY, DAY) == [DAY] and store.first(db) == DAY
