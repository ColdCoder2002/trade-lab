import json
from datetime import date
from pathlib import Path

from backend.services import holidays


def test_matches_frontend_calendar() -> None:
    data = json.loads(Path("lib/nse-holidays.json").read_text(encoding="utf-8"))
    assert {date.fromisoformat(d) for d in data["dates"]} == holidays.NSE_HOLIDAYS


def test_all_holidays_are_weekdays() -> None:
    assert all(d.weekday() < 5 for d in holidays.NSE_HOLIDAYS)


def test_trading_days() -> None:
    assert holidays.is_trading_day(date(2026, 11, 23))  # Monday
    assert not holidays.is_trading_day(date(2026, 11, 24))  # Guru Nanak Jayanti
    assert not holidays.is_trading_day(date(2026, 11, 22))  # Sunday
    assert holidays.previous_trading_day(date(2026, 11, 25)) == date(2026, 11, 23)
    assert holidays.previous_trading_day(date(2026, 11, 23)) == date(2026, 11, 20)


def test_calendar_covers_the_next_month() -> None:
    """Fails a month before the list runs out: add next year's NSE holidays then."""
    from datetime import timedelta

    soon = date.today() + timedelta(days=31)
    assert holidays.last_covered_year() >= soon.year, "add next year's NSE holiday list"
