"""NSE trading calendar. Keep in sync with lib/nse-holidays.json (a test checks it)."""

from datetime import date, timedelta

# Weekday equity trading holidays (NSE circular). Add next year's list when NSE publishes it.
NSE_HOLIDAYS = frozenset(
    date.fromisoformat(d)
    for d in (
        "2026-01-26",
        "2026-03-03",
        "2026-03-26",
        "2026-03-31",
        "2026-04-03",
        "2026-04-14",
        "2026-05-01",
        "2026-05-28",
        "2026-06-26",
        "2026-09-14",
        "2026-10-02",
        "2026-10-20",
        "2026-11-10",
        "2026-11-24",
        "2026-12-25",
        "2027-01-26",
        "2027-03-10",
        "2027-03-22",
        "2027-03-26",
        "2027-04-14",
        "2027-04-15",
        "2027-04-19",
        "2027-05-17",
        "2027-06-16",
        "2027-10-29",
    )
)


def is_trading_day(d: date) -> bool:
    return d.weekday() < 5 and d not in NSE_HOLIDAYS


def previous_trading_day(d: date) -> date:
    """The last trading day strictly before d."""
    d -= timedelta(days=1)
    while not is_trading_day(d):
        d -= timedelta(days=1)
    return d


def closes_week(d: date) -> bool:
    """d is the last trading day of its Mon-Fri week (the weekly candle is complete)."""
    nxt = d + timedelta(days=1)
    while nxt.weekday() < 5:
        if is_trading_day(nxt):
            return False
        nxt += timedelta(days=1)
    return is_trading_day(d)


def last_covered_year() -> int:
    """Last calendar year the holiday list covers (add the next year when NSE publishes it)."""
    return max(d.year for d in NSE_HOLIDAYS)
