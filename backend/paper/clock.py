"""NSE session times as epoch seconds (IST calendar, holidays respected)."""

from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from backend.reference.session import SESSIONS
from backend.services import holidays

IST = ZoneInfo("Asia/Kolkata")


@dataclass(frozen=True)
class Day:
    day: date
    open: int
    square_off: int
    close: int


def _at(day: date, minutes: int) -> int:
    return int(datetime.combine(day, time(minutes // 60, minutes % 60), IST).timestamp())


def session(day: date) -> Day:
    s = SESSIONS.at(day)
    return Day(day, _at(day, s.open), _at(day, s.square_off), _at(day, s.close))


def ist_day(ts: int) -> date:
    return datetime.fromtimestamp(ts, IST).date()


def next_trading_day(d: date) -> date:
    d += timedelta(days=1)
    while not holidays.is_trading_day(d):
        d += timedelta(days=1)
    return d


def trading_days(start: date, end: date) -> list[Day]:
    out = []
    d = start
    while d <= end:
        if holidays.is_trading_day(d):
            out.append(session(d))
        d += timedelta(days=1)
    return out


def is_open(ts: int) -> bool:
    d = ist_day(ts)
    if not holidays.is_trading_day(d):
        return False
    s = session(d)
    return s.open <= ts < s.close


def order_window(ts: int) -> tuple[Day, bool]:
    """The session a new order belongs to, and whether it is an after-market order (AMO)."""
    d = ist_day(ts)
    if holidays.is_trading_day(d):
        s = session(d)
        if ts < s.close:
            return s, ts < s.open
    return session(next_trading_day(d)), True


def session_minutes(start: int, end: int) -> bool:
    """True if any trading minute lies in [start, end)."""
    return any(d.open < end and start < d.close for d in trading_days(ist_day(start), ist_day(end)))
