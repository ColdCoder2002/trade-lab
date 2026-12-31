"""Monthly update checklist: ages, reminders, automatic checks and the issue text."""

from datetime import date, timedelta

import pytest
from sqlalchemy.orm import Session, sessionmaker

from backend.reference.verified import SOURCES
from backend.services import holidays, updates


def test_every_source_is_complete() -> None:
    keys = [s.key for s in SOURCES]
    assert len(keys) == len(set(keys))
    assert {"broker_charges", "statutory_charges", "tax", "holidays", "index_lists"} <= set(keys)
    assert all(s.max_age_days > 0 and s.where and s.check for s in SOURCES)
    broker = next(s for s in SOURCES if s.key == "broker_charges")
    assert broker.max_age_days == 30  # amber on /system after 30 days


def pick(xs: list[updates.Item]) -> updates.Item:
    return next(i for i in xs if i.source.key == "broker_charges")


def test_items_turn_due_after_their_limit() -> None:
    broker = next(s for s in SOURCES if s.key == "broker_charges")
    fresh = updates.items(broker.verified_on + timedelta(days=30))
    late = updates.items(broker.verified_on + timedelta(days=31))
    assert pick(fresh).days == 30 and not pick(fresh).due
    assert pick(late).due


def test_dated_reminders() -> None:
    assert any("Budget" in r for r in updates.reminders(date(2027, 1, 1)))
    assert any("rebalancing" in r for r in updates.reminders(date(2027, 3, 1)))
    assert any("rebalancing" in r for r in updates.reminders(date(2027, 9, 1)))
    assert any("holiday" in r for r in updates.reminders(date(2026, 12, 1)))
    assert not any("holiday" in r for r in updates.reminders(date(2027, 6, 1)))
    assert all("60 days" in updates.reminders(date(2027, m, 1))[-1] for m in range(1, 13))


def test_issue_flags_missing_holidays(
    session_factory: sessionmaker[Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(holidays, "last_covered_year", lambda: 2026)
    with session_factory() as db:
        checks = {c.name: c for c in updates.auto_checks(db, date(2026, 6, 1))}
        assert checks["Holiday calendar"].ok and checks["Database size"].ok
        assert not checks["Daily candle sync"].ok  # empty test database
        late = {c.name: c for c in updates.auto_checks(db, date(2026, 12, 1))}
        assert not late["Holiday calendar"].ok and "add 2027" in late["Holiday calendar"].detail
        title, body, problems = updates.issue(db, date(2026, 12, 1))
    assert title.startswith("Update checklist: Dec 2026") and f"({problems} to fix)" in title
    assert "- [ ] **Broker charges" in body and "backend/reference/verified.py" in body
    assert "next year's holiday list" in body
