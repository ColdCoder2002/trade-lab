"""Nightly packing: every stored day once, at the current version; old versions rebuilt."""

from datetime import date

import pytest
from sqlalchemy.orm import Session, sessionmaker

from backend.db.models import FnoSimDay
from backend.fno.sim import day as sd
from scripts import fno_packets as fp
from tests.fno.sim.helpers import DAY, PREV, seed

TODAY = date(2026, 1, 6)


@pytest.fixture
def db(session_factory: sessionmaker[Session]) -> Session:
    sd.clear_memo()
    s = session_factory()
    seed(s)
    return s


def test_packs_missing_days_once(db: Session) -> None:
    db.add(FnoSimDay(day=PREV, version=sd.VERSION - 1, payload=b"old"))
    db.commit()
    todo = fp.missing(db, TODAY, date(2021, 1, 1))
    assert todo == [PREV, DAY]
    assert fp.pack_days(db, todo) == (2, 0)
    assert sd.packed_days(db, TODAY) == [PREV, DAY]
    assert fp.missing(db, TODAY, date(2021, 1, 1)) == []


def test_from_date_limits_the_days(db: Session) -> None:
    assert fp.missing(db, TODAY, DAY) == [DAY]


def test_a_day_without_a_session_is_skipped(db: Session) -> None:
    assert fp.pack_days(db, [date(2025, 12, 31)]) == (0, 1)
