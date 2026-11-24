"""Run cache: keys, trimming and expiry."""

from datetime import date, timedelta

import pytest
from sqlalchemy.orm import Session, sessionmaker

from backend.db.models import BacktestRun, User, utcnow
from backend.services import runs


def add_run(db: Session, user_id: int, key: str, **kw: object) -> BacktestRun:
    return runs.store(
        db,
        user_id,
        key,
        symbol="RELIANCE",
        strategy_id="x",
        strategy_name="X",
        timeframe="1D",
        period="5Y",
        request={},
        summary={},
        result_json="{}",
        **kw,  # type: ignore[arg-type]
    )


def test_key_changes_with_inputs() -> None:
    base = runs.cache_key({"period": "5Y"}, {"id": "a"}, [], date(2026, 1, 1))
    assert base == runs.cache_key({"period": "5Y"}, {"id": "a"}, [], date(2026, 1, 1))
    assert base != runs.cache_key(
        {"period": "5Y"}, {"id": "a"}, [], date(2026, 1, 2)
    )  # window moved
    assert base != runs.cache_key({"period": "5Y"}, {"id": "b"}, [], date(2026, 1, 1))
    assert base != runs.cache_key(
        {"period": "5Y"}, {"id": "a"}, [["1", "1d", 1, 2, 3]], date(2026, 1, 1)
    )
    fixed = runs.cache_key({"period": "max"}, {"id": "a"}, [], date(2026, 1, 1))
    assert fixed == runs.cache_key({"period": "max"}, {"id": "a"}, [], date(2026, 1, 9))


def test_unsaved_runs_are_trimmed_and_expire(
    session_factory: sessionmaker[Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(runs, "MAX_UNSAVED", 2)
    now = utcnow()
    with session_factory() as db:
        db.add(User(id=1, client_code="A"))
        db.flush()
        a = add_run(db, 1, "a", now=now - timedelta(minutes=3))
        runs.update(db, a, saved=True)
        add_run(db, 1, "b", now=now - timedelta(minutes=2))
        add_run(db, 1, "c", now=now - timedelta(minutes=1))
        add_run(db, 1, "d", now=now)
        keys = sorted(r.cache_key for r in db.query(BacktestRun))
        assert keys == ["a", "c", "d"]  # saved ones never count, oldest unsaved dropped
        assert runs.find(db, 1, "c", now=now + timedelta(days=31)) is None
        assert runs.purge_expired(db, now + timedelta(days=31)) == 2
        assert [r.cache_key for r in db.query(BacktestRun)] == ["a"]
        assert runs.find(db, 1, "a", now=now + timedelta(days=400)) is not None


def test_tags_are_cleaned() -> None:
    assert runs.clean_tags(["  Nifty ", "nifty", "a,b", ""]) == "nifty,a b"
    assert len(runs.clean_tags([f"t{i}" for i in range(20)]).split(",")) == runs.MAX_TAGS
