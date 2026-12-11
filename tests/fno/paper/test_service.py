from datetime import date

from backend.fno.paper.service import view_day
from tests.fno.paper.helpers import at


def test_view_day_is_the_last_session_out_of_hours() -> None:
    fri, sat, mon = date(2026, 1, 2), date(2026, 1, 3), date(2026, 1, 5)
    assert view_day(at(14, 0, fri)) == fri
    assert view_day(at(23, 30, fri)) == fri
    assert view_day(at(0, 10, sat)) == fri
    assert view_day(at(8, 0, mon)) == fri  # before Monday's open
    assert view_day(at(9, 15, mon)) == mon
