"""Prices inside a replayed minute, the same in the browser (lib/fno/sim.ts) and here, so the
page shows what the paper engine fills at.

The index moves through each 1-minute candle along a fixed path: open at 0 s, then the low and
the high (or the high and the low on a falling minute) at 20 s and 40 s, the close at 60 s.
An option's premium is Black-Scholes on that index price with the minute's volatility and the
time to expiry at the minute's start, rounded to the 0.05 tick (at least one tick).
"""

import math
from dataclasses import dataclass
from datetime import UTC, date, datetime
from decimal import Decimal

from backend.fno.paper.types import Px
from backend.fno.pricing import bs

TICKS_PER_RUPEE = 20  # 0.05 tick
STEP_S = 20  # path points at 0, 20, 40, 60 s


@dataclass(frozen=True)
class Minute:
    ts: int  # start, epoch seconds
    o: float  # rupees
    h: float
    low: float
    c: float

    def path(self) -> tuple[float, float, float, float]:
        if self.c >= self.o:
            return self.o, self.low, self.h, self.c
        return self.o, self.h, self.low, self.c


def spot_at(m: Minute, sec: int) -> float:
    """The index `sec` seconds (0-60) into the minute."""
    pts = m.path()
    sec = min(max(sec, 0), 60)
    i = min(sec // STEP_S, 2)
    frac = (sec - i * STEP_S) / STEP_S
    return pts[i] + (pts[i + 1] - pts[i]) * frac


def tick_round(p: float) -> Decimal:
    ticks = max(math.floor(p * TICKS_PER_RUPEE + 0.5), 1)
    return (Decimal(ticks) / TICKS_PER_RUPEE).quantize(Decimal("0.01"))


def years(expiry: date, ts: int) -> float:
    return bs.years_to(expiry, datetime.fromtimestamp(ts, UTC))


def premium(
    spot: float, strike: float, expiry: date, minute_ts: int, iv: float, rate: float, call: bool
) -> Decimal:
    return tick_round(bs.price(spot, strike, years(expiry, minute_ts), iv, rate, call))


def clamp(p: Decimal, hl: tuple[Decimal, Decimal] | None) -> Decimal:
    """Kept inside the day's real low / high when known (bhavcopy days)."""
    return p if hl is None else min(max(p, hl[0]), hl[1])


def option_minute(
    m: Minute,
    strike: float,
    expiry: date,
    iv: float,
    rate: float,
    call: bool,
    hl: tuple[Decimal, Decimal] | None = None,
) -> Px:
    """The option's 1-minute candle (what the engine replays)."""
    vals = [
        clamp(premium(x, strike, expiry, m.ts, iv, rate, call), hl) for x in (m.o, m.h, m.low, m.c)
    ]
    o, a, b, c = vals
    return Px(m.ts, m.ts + 60, o, max(a, b), min(a, b), c)
