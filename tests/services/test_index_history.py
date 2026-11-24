"""Dated index member lists."""

from datetime import date

from sqlalchemy.orm import Session, sessionmaker

from backend.db.models import IndexSnapshot
from backend.services import index_history


def test_records_only_changes_and_finds_the_list_in_force(
    session_factory: sessionmaker[Session],
) -> None:
    with session_factory() as db:
        assert index_history.record(db, {"NIFTY50": ["tcs", "RELIANCE"]}, date(2027, 1, 1)) == 1
        assert index_history.record(db, {"NIFTY50": ["RELIANCE", "TCS"]}, date(2027, 2, 1)) == 0
        assert (
            index_history.record(
                db, {"NIFTY50": ["RELIANCE", "INFY"], "EMPTY": []}, date(2027, 4, 1)
            )
            == 1
        )
        assert db.query(IndexSnapshot).count() == 2
        assert index_history.members_at(db, "NIFTY50", date(2026, 12, 31)) is None
        assert index_history.members_at(db, "NIFTY50", date(2027, 3, 15)) == (
            date(2027, 1, 1),
            ["RELIANCE", "TCS"],
        )
        assert index_history.members_at(db, "NIFTY50", date(2027, 5, 1)) == (
            date(2027, 4, 1),
            ["INFY", "RELIANCE"],
        )
        assert index_history.recorded_since(db, "NIFTY50") == date(2027, 1, 1)
