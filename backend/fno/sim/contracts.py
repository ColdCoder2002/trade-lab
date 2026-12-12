"""Option contracts of a replayed day. Angel keeps no expired contracts, so days before we
started recording use made-up tokens ("S" + expiry + C / P + strike) with the expiry from
the weekday rule; recorded days use the real ones."""

import re
from collections.abc import Callable
from datetime import date, timedelta

from backend.fno.paper.types import Opt
from backend.reference.fno import WEEKLY_EXPIRY_WEEKDAY

MONTHS = ("JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC")
_SYNTH = re.compile(r"^S(\d{6})([CP])(\d{3,6})$")


def synth_token(expiry: date, strike: int, opt: Opt) -> str:
    return f"S{expiry:%y%m%d}{opt[0]}{strike}"


def parse_synth(token: str) -> tuple[date, int, Opt] | None:
    m = _SYNTH.match(token)
    if not m:
        return None
    raw, side, strike = m.groups()
    y, mo, d = int(raw[:2]), int(raw[2:4]), int(raw[4:])
    try:
        expiry = date(2000 + y, mo, d)
    except ValueError:
        return None
    return expiry, int(strike), "CE" if side == "C" else "PE"


def symbol(underlying: str, expiry: date, strike: int, opt: Opt) -> str:
    """Angel's style: NIFTY09JAN2523500CE."""
    return f"{underlying}{expiry.day:02d}{MONTHS[expiry.month - 1]}{expiry:%y}{strike}{opt}"


def weekly_expiry(day: date, trading: Callable[[date], bool]) -> date:
    """The nearest weekly expiry on or after `day`; a holiday moves it to the day before."""
    for ahead in range(7):
        d = day + timedelta(days=ahead)
        if d.weekday() != WEEKLY_EXPIRY_WEEKDAY.at(d):
            continue
        while not trading(d) and d > day:
            d -= timedelta(days=1)
        return d
    raise AssertionError("a weekday repeats every 7 days")
