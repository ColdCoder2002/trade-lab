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


def test_calendar_covers_this_year() -> None:
    """Fails once the year runs past the list: add the new year's NSE holidays (NSE publishes
    the list by circular in December)."""
    assert holidays.last_covered_year() >= date.today().year, "add this year's NSE holiday list"


def test_closes_week() -> None:
    assert holidays.closes_week(date(2026, 12, 4))  # Friday
    assert not holidays.closes_week(date(2026, 12, 3))  # Thursday
    assert holidays.closes_week(date(2026, 12, 24))  # Thursday before the Christmas Friday
    assert not holidays.closes_week(date(2026, 12, 25))  # the holiday itself
    assert not holidays.closes_week(date(2026, 12, 5))  # Saturday
