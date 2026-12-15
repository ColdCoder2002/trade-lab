"""Reversal strategies (Step 7a, batch 3): price stretched too far or hit a level, and turns.
Plain first-guess rules, one trade a day, 10-60 points risk, target 2R; the backtest decides."""

from datetime import time
from decimal import Decimal

from backend.analytics.indicators.bands import bollinger
from backend.analytics.indicators.oscillators import rsi
from backend.analytics.indicators.trend import atr
from backend.fno.backtest.strategy import Candle, Context, Signal, Strategy
from backend.fno.strategies.common import (
    BUFFER,
    NEAR,
    body,
    down,
    floats,
    green,
    high_of,
    levels,
    low_of,
    pivot_highs,
    pivot_lows,
    ready,
    red,
    touched_resistance,
    touched_support,
    up,
)

RSI_LOW, RSI_HIGH = 30.0, 70.0
STRETCH_ATR = 2.0  # VWAP stretch: this many ATRs away from VWAP
PIN_WICK_X_BODY = 3
PIN_WICK_OF_RANGE = Decimal(2) / 3
MIN_RANGE = Decimal(8)
STAR_BIG_BODY = Decimal("0.6")  # first star candle: body at least 60% of its range
STAR_SMALL = Decimal("0.3")  # middle star candle: body at most 30% of the first one's
FVG_MIN = Decimal(5)
FVG_LOOKBACK = 12
EQUAL = Decimal(3)  # equal highs / lows: within 3 points
SWEEP_MIN = Decimal(3)
POOL_LOOKBACK = 30
PIVOTS = ("P", "TC", "BC", "R1", "R2", "S1", "S2")


def rsi_level(ctx: Context) -> Signal | None:
    """RSI (14) back above 30 after the dip reached a support level (or back under 70 at a
    resistance)."""
    if not ready(ctx) or len(ctx.today) < 3:
        return None
    f = floats(ctx)
    r = rsi(f.closes, 14)
    r0, r1 = r[-2], r[-1]
    if r0 is None or r1 is None:
        return None
    three = ctx.today[-3:]
    if r0 < RSI_LOW <= r1 and (lv := touched_support(ctx, low_of(three))):
        return up(ctx.last, low_of(three) - BUFFER, f"RSI back over 30 at {lv[0]} {lv[1]}")
    if r0 > RSI_HIGH >= r1 and (lv := touched_resistance(ctx, high_of(three))):
        return down(ctx.last, high_of(three) + BUFFER, f"RSI back under 70 at {lv[0]} {lv[1]}")
    return None


def bb_reentry(ctx: Context) -> Signal | None:
    """A close outside the Bollinger band, then a close back inside."""
    if not ready(ctx) or len(ctx.today) < 2:
        return None
    f = floats(ctx)
    b = bollinger(f.closes, 20, 2.0)
    u0, l0, u1, l1 = b.upper[-2], b.lower[-2], b.upper[-1], b.lower[-1]
    if u0 is None or l0 is None or u1 is None or l1 is None:
        return None
    c, prev = ctx.last, ctx.today[-2]
    if f.closes[-2] < l0 and f.closes[-1] > l1 and green(c):
        return up(c, min(c.low, prev.low) - BUFFER, "Closed back inside the lower Bollinger band")
    if f.closes[-2] > u0 and f.closes[-1] < u1 and red(c):
        return down(c, max(c.high, prev.high) + BUFFER, "Closed back inside the upper band")
    return None


def vwap_stretch(ctx: Context) -> Signal | None:
    """Two ATRs below VWAP, then a candle closing above the one before (or the mirror)."""
    if not ready(ctx, first=time(10, 0)) or len(ctx.today) < 2:
        return None
    vwap = ctx.level("VWAP")
    if vwap is None:
        return None
    f = floats(ctx)
    a = atr(f.highs, f.lows, f.closes, 14)[-2]
    if a is None:
        return None
    gap = Decimal(str(round(STRETCH_ATR * a, 2)))
    c, prev = ctx.last, ctx.today[-2]
    if prev.close < vwap - gap and c.close > prev.high and green(c):
        return up(c, min(c.low, prev.low) - BUFFER, f"Stretched far below VWAP {vwap}")
    if prev.close > vwap + gap and c.close < prev.low and red(c):
        return down(c, max(c.high, prev.high) + BUFFER, f"Stretched far above VWAP {vwap}")
    return None


def engulfing(ctx: Context) -> Signal | None:
    """A candle whose body swallows the one before, at a support (resistance) level."""
    if not ready(ctx) or len(ctx.today) < 2:
        return None
    c, prev = ctx.last, ctx.today[-2]
    if body(c) <= body(prev):
        return None
    lo, hi = min(c.low, prev.low), max(c.high, prev.high)
    bull = red(prev) and green(c) and c.open <= prev.close and c.close >= prev.open
    if bull and (lv := touched_support(ctx, lo)):
        return up(c, lo - BUFFER, f"Bullish engulfing at {lv[0]} {lv[1]}")
    bear = green(prev) and red(c) and c.open >= prev.close and c.close <= prev.open
    if bear and (lv := touched_resistance(ctx, hi)):
        return down(c, hi + BUFFER, f"Bearish engulfing at {lv[0]} {lv[1]}")
    return None


def pin_cpr(ctx: Context) -> Signal | None:
    """A pin bar (wick 3x the body, two thirds of the candle) off a CPR / pivot level."""
    if not ready(ctx):
        return None
    c = ctx.last
    rng = c.high - c.low
    if rng < MIN_RANGE:
        return None
    lw, hw = min(c.open, c.close) - c.low, c.high - max(c.open, c.close)
    piv = levels(ctx, *PIVOTS)
    if lw >= PIN_WICK_X_BODY * body(c) and lw >= rng * PIN_WICK_OF_RANGE:
        hit = [(k, p) for k, p in piv if c.low <= p + NEAR and c.close > p]
        if hit:
            k, p = max(hit, key=lambda x: x[1])
            return up(c, c.low - BUFFER, f"Pin bar off {k} {p}")
    if hw >= PIN_WICK_X_BODY * body(c) and hw >= rng * PIN_WICK_OF_RANGE:
        hit = [(k, p) for k, p in piv if c.high >= p - NEAR and c.close < p]
        if hit:
            k, p = min(hit, key=lambda x: x[1])
            return down(c, c.high + BUFFER, f"Pin bar off {k} {p}")
    return None


def _star(a: Candle, b: Candle, c: Candle, bull: bool) -> bool:
    if a.high - a.low < MIN_RANGE or body(a) < (a.high - a.low) * STAR_BIG_BODY:
        return False
    if body(b) > body(a) * STAR_SMALL:
        return False
    mid = (a.open + a.close) / 2
    if bull:
        return red(a) and green(c) and c.close > mid
    return green(a) and red(c) and c.close < mid


def three_candle(ctx: Context) -> Signal | None:
    """Morning star (big red, small candle, green closing past the red's middle) or evening
    star."""
    if not ready(ctx) or len(ctx.today) < 3:
        return None
    a, b, c = ctx.today[-3:]
    if _star(a, b, c, bull=True):
        return up(c, low_of((a, b, c)) - BUFFER, "Morning star")
    if _star(a, b, c, bull=False):
        return down(c, high_of((a, b, c)) + BUFFER, "Evening star")
    return None


def failed_orb(ctx: Context) -> Signal | None:
    """A close outside the opening range, then the first close back past its middle: the
    breakout failed, trade the other way."""
    if not ready(ctx, last=time(12, 0)):
        return None
    hi, lo = ctx.level("ORH"), ctx.level("ORL")
    after = ctx.today[3:]
    if hi is None or lo is None or len(after) < 2:
        return None
    mid, c, before = (hi + lo) / 2, ctx.last, after[:-1]
    ups = [i for i, x in enumerate(before) if x.close > hi]
    if ups and c.close < mid and all(x.close >= mid for x in before[ups[0] :]):
        return down(c, high_of(ctx.today[-3:]) + BUFFER, f"Breakout above {hi} failed")
    downs = [i for i, x in enumerate(before) if x.close < lo]
    if downs and c.close > mid and all(x.close <= mid for x in before[downs[0] :]):
        return up(c, low_of(ctx.today[-3:]) - BUFFER, f"Breakdown below {lo} failed")
    return None


def fvg_fill(ctx: Context) -> Signal | None:
    """A fair value gap (three candles, the first's high below the third's low) left earlier
    today; price comes back into it and closes above its bottom (or the mirror)."""
    if not ready(ctx) or len(ctx.today) < 5:
        return None
    c, cs = ctx.last, ctx.today[-FVG_LOOKBACK - 1 : -1]
    for i in range(len(cs) - 3, -1, -1):
        a, d, later = cs[i], cs[i + 2], cs[i + 3 :]
        if d.low - a.high >= FVG_MIN and all(x.low > d.low for x in later):
            if c.low <= d.low and c.close > a.high and green(c):
                return up(c, a.high - BUFFER, f"Filled the gap {a.high}-{d.low} and held")
            return None
        if a.low - d.high >= FVG_MIN and all(x.high < d.high for x in later):
            if c.high >= d.high and c.close < a.low and red(c):
                return down(c, a.low + BUFFER, f"Filled the gap {d.high}-{a.low} and held")
            return None
    return None


def _pools(cs: tuple[Candle, ...], idx: list[int], price: str) -> list[Decimal]:
    """Prices touched by two swing points (3+ candles apart) within EQUAL points."""
    out: list[Decimal] = []
    for n, i in enumerate(idx):
        for j in idx[n + 1 :]:
            a, b = getattr(cs[i], price), getattr(cs[j], price)
            if j - i >= 3 and abs(a - b) <= EQUAL:
                out.append(min(a, b) if price == "low" else max(a, b))
    return out


def equal_sweep(ctx: Context) -> Signal | None:
    """Equal lows (a pool of stops) swept by 3+ points and closed back above (or the mirror
    at equal highs)."""
    if not ready(ctx):
        return None
    cs = (ctx.history + ctx.today)[-POOL_LOOKBACK - 1 : -1]
    c = ctx.last
    lows = [p for p in _pools(cs, pivot_lows(cs), "low") if c.low < p - SWEEP_MIN]
    lows = [p for p in lows if c.close > p]
    if lows:
        p = max(lows)
        return up(c, c.low - BUFFER, f"Swept the equal lows at {p} and closed back above")
    highs = [p for p in _pools(cs, pivot_highs(cs), "high") if c.high > p + SWEEP_MIN]
    highs = [p for p in highs if c.close < p]
    if highs:
        p = min(highs)
        return down(c, c.high + BUFFER, f"Swept the equal highs at {p} and closed back below")
    return None


REVERSAL: tuple[Strategy, ...] = (
    Strategy("rsi_level", "RSI extreme at a level", rsi_level, "RSI turns at support / resistance"),
    Strategy("bb_reentry", "Bollinger band re-entry", bb_reentry, "Close back inside the bands"),
    Strategy("vwap_stretch", "VWAP stretch snap-back", vwap_stretch, "2 ATR from VWAP, turns"),
    Strategy("engulfing", "Engulfing at a level", engulfing, "Engulfing candle at a level"),
    Strategy("pin_cpr", "Pin bar at CPR / pivot", pin_cpr, "Long-wick pin off a pivot level"),
    Strategy("three_candle", "Morning / evening star", three_candle, "3-candle reversal"),
    Strategy("failed_orb", "Failed opening range breakout", failed_orb, "Breakout fails, reverse"),
    Strategy("fvg_fill", "Fair value gap fill", fvg_fill, "Back into a gap, holds its edge"),
    Strategy("equal_sweep", "Equal highs / lows sweep", equal_sweep, "Sweep of a stop pool"),
)
