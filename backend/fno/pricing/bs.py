"""Black-Scholes prices, Greeks and implied volatility for European index options (pure).

Floats are fine here: these are display and decision values, never money balances.
"""

import math
from dataclasses import dataclass
from datetime import date, datetime, time
from zoneinfo import ZoneInfo

IST = ZoneInfo("Asia/Kolkata")
EXPIRY_TIME = time(15, 30)
YEAR_S = 365 * 24 * 3600
MIN_YEARS = 60 / YEAR_S  # never price with zero time left


def _cdf(x: float) -> float:
    return 0.5 * math.erfc(-x / math.sqrt(2))


def _pdf(x: float) -> float:
    return math.exp(-x * x / 2) / math.sqrt(2 * math.pi)


def years_to(expiry: date, now: datetime) -> float:
    """Calendar time from now to 15:30 IST on the expiry day, in years."""
    end = datetime.combine(expiry, EXPIRY_TIME, tzinfo=IST)
    return max((end - now).total_seconds() / YEAR_S, MIN_YEARS)


def _d1_d2(spot: float, strike: float, t: float, vol: float, rate: float) -> tuple[float, float]:
    sq = vol * math.sqrt(t)
    d1 = (math.log(spot / strike) + (rate + vol * vol / 2) * t) / sq
    return d1, d1 - sq


def price(spot: float, strike: float, t: float, vol: float, rate: float, call: bool) -> float:
    d1, d2 = _d1_d2(spot, strike, t, vol, rate)
    disc = strike * math.exp(-rate * t)
    if call:
        return spot * _cdf(d1) - disc * _cdf(d2)
    return disc * _cdf(-d2) - spot * _cdf(-d1)


@dataclass(frozen=True)
class Greeks:
    delta: float
    gamma: float
    theta: float  # premium change per calendar day
    vega: float  # premium change per 1 volatility point (1%)


def greeks(spot: float, strike: float, t: float, vol: float, rate: float, call: bool) -> Greeks:
    d1, d2 = _d1_d2(spot, strike, t, vol, rate)
    sqt = math.sqrt(t)
    disc = strike * math.exp(-rate * t)
    decay = -spot * _pdf(d1) * vol / (2 * sqt)
    carry = -rate * disc * _cdf(d2) if call else rate * disc * _cdf(-d2)
    return Greeks(
        delta=_cdf(d1) if call else _cdf(d1) - 1,
        gamma=_pdf(d1) / (spot * vol * sqt),
        theta=(decay + carry) / 365,
        vega=spot * _pdf(d1) * sqt / 100,
    )


def implied_vol(
    premium: float, spot: float, strike: float, t: float, rate: float, call: bool
) -> float | None:
    """The volatility that gives this premium (bisection); None when no volatility can,
    e.g. a premium below the option's intrinsic value."""
    lo, hi = 0.005, 4.0
    if premium <= price(spot, strike, t, lo, rate, call) or premium >= price(
        spot, strike, t, hi, rate, call
    ):
        return None
    for _ in range(80):
        mid = (lo + hi) / 2
        if price(spot, strike, t, mid, rate, call) < premium:
            lo = mid
        else:
            hi = mid
        if hi - lo < 1e-7:
            break
    return (lo + hi) / 2
