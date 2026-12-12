"""One volatility curve (smile) for a whole option chain from a bhavcopy, the way a market's
chain hangs together: every strike's volatility from its out-of-the-money side (the one that
trades), a lone odd print smoothed away by its neighbours, and the forward from put-call
parity. Pure: plain floats in, plain floats out.

Odd prints are common: NSE's open is the day's first trade, which for many strikes happens
minutes after 09:15 or is a stale order from the day before.
"""

import bisect
import math
import statistics
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

from backend.fno.pricing import bs

MIN_PRICE = 0.5  # cheaper prints (ticks near zero) say nothing about volatility
IV_FLOOR, IV_CAP = 0.03, 1.5
PARITY_STRIKES = 3  # strikes each side of the money used for the forward


@dataclass(frozen=True)
class Smile:
    """Volatility by log-moneyness at the chain's strikes, straight lines between them and
    flat beyond the last ones."""

    xs: tuple[float, ...]
    ivs: tuple[float, ...]

    def iv(self, strike: float, spot: float) -> float:
        x = math.log(strike / spot)
        xs, vs = self.xs, self.ivs
        if x <= xs[0]:
            return vs[0]
        if x >= xs[-1]:
            return vs[-1]
        i = bisect.bisect_right(xs, x)
        f = (x - xs[i - 1]) / (xs[i] - xs[i - 1])
        return vs[i - 1] + (vs[i] - vs[i - 1]) * f


def basis(opts: Sequence[Sequence[Any]], spot: float, t: float, rate: float, col: int) -> float:
    """How far the market's forward sits above spot, in index points as of now (put-call
    parity on the strikes nearest the money: C - P = S' - K e^(-rt)); 0 when unknown."""
    calls = {float(o[0]): float(o[col]) for o in opts if o[1] == "C" and float(o[col]) > 0}
    puts = {float(o[0]): float(o[col]) for o in opts if o[1] == "P" and float(o[col]) > 0}
    both = sorted(set(calls) & set(puts), key=lambda k: abs(k - spot))[: 2 * PARITY_STRIKES]
    if not both:
        return 0.0
    return statistics.median(calls[k] - puts[k] + k * math.exp(-rate * t) for k in both) - spot


def fit(pts: list[tuple[float, float]]) -> Smile | None:
    """Each strike keeps its own volatility, except a print out of line with both neighbours:
    every inner point becomes the median of itself and its two neighbours, which removes a
    lone odd print (a stale first trade) and leaves a smooth chain as it is."""
    if not pts:
        return None
    pts = sorted(pts)
    vs = [v for _, v in pts]
    smooth = [vs[0]] + [statistics.median(vs[i - 1 : i + 2]) for i in range(1, len(vs) - 1)]
    if len(vs) > 1:
        smooth.append(vs[-1])
    return Smile(tuple(x for x, _ in pts), tuple(smooth))


def smile(
    opts: Sequence[Sequence[Any]], spot: float, t: float, rate: float, col: int
) -> Smile | None:
    """The chain's curve from one price column (2 = open, 5 = close) at index level `spot`
    (forward basis already added) and `t` years to expiry."""
    if t <= 0:
        return None
    pts: list[tuple[float, float]] = []
    for o in opts:
        strike, side, price = float(o[0]), o[1], float(o[col])
        otm = side == "C" if strike >= spot else side == "P"
        if not otm or price < MIN_PRICE:
            continue
        iv = bs.implied_vol(price, spot, strike, t, rate, side == "C")
        if iv is not None and IV_FLOOR <= iv <= IV_CAP:
            pts.append((math.log(strike / spot), iv))
    return fit(pts)
