"""Breakout strategies (Step 7a, batch 1): price leaves a range or a level and keeps going.
Plain first-guess rules, one trade a day, 10-60 points risk, target 2R; the backtest decides."""

from datetime import time
from decimal import Decimal

from backend.analytics.indicators.bands import bollinger
from backend.fno.backtest.strategy import Candle, Context, Signal, Strategy
from backend.fno.strategies.common import (
    BUFFER,
    down,
    floats,
    green,
    high_of,
    levels,
    low_of,
    ready,
    red,
    up,
)

GAP_MIN_PCT = Decimal("0.3")  # gap strategies: gap of at least 0.3% (~80 points)
GAP_MAX_PCT = Decimal("1.0")
SQUEEZE_OF_AVG = 0.7  # Bollinger squeeze: width under 70% of its 60-candle average


def _first_out(ctx: Context, n: int, until: time) -> tuple[Decimal, Decimal, Candle, str] | None:
    """The first close outside the range of today's first n candles: (high, low, candle, side)."""
    if not ready(ctx, last=until) or len(ctx.today) <= n:
        return None
    hi, lo = high_of(ctx.today[:n]), low_of(ctx.today[:n])
    after, c = ctx.today[n:-1], ctx.last
    if c.close > hi and all(x.close <= hi for x in after):
        return hi, lo, c, "up"
    if c.close < lo and all(x.close >= lo for x in after):
        return hi, lo, c, "down"
    return None


def _first_close_past(ctx: Context, level: Decimal) -> str | None:
    """'up' when this close is today's first above the level, 'down' for the first below."""
    c, before = ctx.last, ctx.today[:-1]
    if c.close > level and ctx.today[0].open <= level and all(x.close <= level for x in before):
        return "up"
    if c.close < level and ctx.today[0].open >= level and all(x.close >= level for x in before):
        return "down"
    return None


def orb30(ctx: Context) -> Signal | None:
    """First close outside the 09:15-09:45 range; stop at the range's middle."""
    got = _first_out(ctx, 6, time(11, 30))
    if got is None:
        return None
    hi, lo, c, side = got
    mid = (hi + lo) / 2
    if side == "up":
        return up(c, mid, f"Closed above the 30-minute range high {hi}")
    return down(c, mid, f"Closed below the 30-minute range low {lo}")


def first_hour(ctx: Context) -> Signal | None:
    """First close outside the first hour's high / low (09:15-10:15)."""
    got = _first_out(ctx, 12, time(13, 30))
    if got is None:
        return None
    hi, lo, c, side = got
    if side == "up":
        return up(c, min(c.low, hi) - BUFFER, f"Broke the first-hour high {hi}")
    return down(c, max(c.high, lo) + BUFFER, f"Broke the first-hour low {lo}")


def inside_bar(ctx: Context) -> Signal | None:
    """A candle inside the one before it, then a close beyond the bigger candle."""
    if not ready(ctx) or len(ctx.today) < 3:
        return None
    mother, inside, c = ctx.today[-3], ctx.today[-2], ctx.last
    if not (inside.high <= mother.high and inside.low >= mother.low):
        return None
    if c.close > mother.high:
        return up(c, inside.low - BUFFER, "Broke out of an inside bar upward")
    if c.close < mother.low:
        return down(c, inside.high + BUFFER, "Broke out of an inside bar downward")
    return None


def nr7(ctx: Context) -> Signal | None:
    """The narrowest candle of the last seven, then a close beyond it."""
    cs = ctx.history + ctx.today
    if not ready(ctx) or len(ctx.today) < 2 or len(cs) < 8:
        return None
    seven, c = cs[-8:-1], ctx.last
    nr = seven[-1]
    if nr.high - nr.low >= min(x.high - x.low for x in seven[:-1]):
        return None
    if c.close > nr.high:
        return up(c, nr.low - BUFFER, "Broke above the narrowest candle of seven (NR7)")
    if c.close < nr.low:
        return down(c, nr.high + BUFFER, "Broke below the narrowest candle of seven (NR7)")
    return None


def cpr_breakout(ctx: Context) -> Signal | None:
    """Narrow-CPR day (under 0.25% wide): the first close above / below the CPR."""
    if not ready(ctx):
        return None
    p, tc, bc = ctx.level("P"), ctx.level("TC"), ctx.level("BC")
    if p is None or tc is None or bc is None or abs(tc - bc) / p * 100 >= Decimal("0.25"):
        return None
    top, bottom, c = max(tc, bc), min(tc, bc), ctx.last
    if _first_close_past(ctx, top) == "up":
        return up(c, min(c.low, bottom) - BUFFER, f"Narrow CPR day: closed above CPR {top}")
    if _first_close_past(ctx, bottom) == "down":
        return down(c, max(c.high, top) + BUFFER, f"Narrow CPR day: closed below CPR {bottom}")
    return None


def pivot_break(ctx: Context) -> Signal | None:
    """The first close above R1 (or below S1) today."""
    if not ready(ctx):
        return None
    c, r1, s1 = ctx.last, ctx.level("R1"), ctx.level("S1")
    if r1 is not None and _first_close_past(ctx, r1) == "up":
        return up(c, min(c.low, r1) - BUFFER, f"First close above R1 {r1}")
    if s1 is not None and _first_close_past(ctx, s1) == "down":
        return down(c, max(c.high, s1) + BUFFER, f"First close below S1 {s1}")
    return None


def round_retest(ctx: Context) -> Signal | None:
    """Crossed a round 100 earlier today, came back to it and held."""
    if not ready(ctx) or len(ctx.today) < 3:
        return None
    c, before, start = ctx.last, ctx.today[:-1], ctx.today[0].open
    for _, r in sorted(levels(ctx, "ROUND"), key=lambda x: abs(x[1] - c.close)):
        broke_up = start < r and any(x.close > r for x in before)
        if broke_up and c.low <= r + BUFFER and c.close > max(r, c.open):
            return up(c, min(c.low, r) - BUFFER, f"Retest of round number {r} held")
        broke_down = start > r and any(x.close < r for x in before)
        if broke_down and c.high >= r - BUFFER and c.close < min(r, c.open):
            return down(c, max(c.high, r) + BUFFER, f"Retest of round number {r} held")
    return None


def donchian20(ctx: Context) -> Signal | None:
    """A close beyond the highest high / lowest low of the last 20 candles."""
    cs = ctx.history + ctx.today
    if not ready(ctx) or len(cs) < 22:
        return None
    c, prev, past = cs[-1], cs[-2], cs[-21:-1]
    hi, lo = high_of(past), low_of(past)
    if c.close > hi and prev.close <= high_of(cs[-22:-2]):
        return up(c, low_of(cs[-3:]) - BUFFER, f"New 20-candle high above {hi}")
    if c.close < lo and prev.close >= low_of(cs[-22:-2]):
        return down(c, high_of(cs[-3:]) + BUFFER, f"New 20-candle low below {lo}")
    return None


def bb_squeeze(ctx: Context) -> Signal | None:
    """Bollinger bands squeezed tight, then a close outside them; stop at the middle band."""
    if not ready(ctx):
        return None
    f = floats(ctx)
    b = bollinger(f.closes, 20, 2.0)
    pairs = zip(b.upper[-61:-1], b.lower[-61:-1], strict=True)
    widths = [u - lo for u, lo in pairs if u is not None and lo is not None]
    u0, l0, m1 = b.upper[-2], b.lower[-2], b.mid[-1]
    u1, l1 = b.upper[-1], b.lower[-1]
    if len(widths) < 40 or u0 is None or l0 is None or m1 is None or u1 is None or l1 is None:
        return None
    if u0 - l0 >= SQUEEZE_OF_AVG * sum(widths) / len(widths):
        return None
    c, mid = ctx.last, Decimal(str(round(m1, 2)))
    if float(c.close) > u1:
        return up(c, mid, "Broke out of a Bollinger squeeze upward")
    if float(c.close) < l1:
        return down(c, mid, "Broke out of a Bollinger squeeze downward")
    return None


def _gap_pct(ctx: Context) -> Decimal | None:
    pdc = ctx.level("PDC")
    if pdc is None or not ctx.today:
        return None
    return (ctx.today[0].open - pdc) / pdc * 100


def gap_go(ctx: Context) -> Signal | None:
    """Gap of 0.3-1% that holds for 15 minutes, then a close past the first 15 minutes' extreme
    in the gap's direction."""
    gap = _gap_pct(ctx)
    if gap is None or not GAP_MIN_PCT <= abs(gap) <= GAP_MAX_PCT:
        return None
    got = _first_out(ctx, 3, time(10, 30))
    if got is None:
        return None
    hi, lo, c, side = got
    first, third = ctx.today[0], ctx.today[2]
    if gap > 0 and side == "up" and third.close >= first.open:
        return up(c, lo - BUFFER, f"Gap up {gap:.2f}% held and broke higher")
    if gap < 0 and side == "down" and third.close <= first.open:
        return down(c, hi + BUFFER, f"Gap down {abs(gap):.2f}% held and broke lower")
    return None


def gap_fill(ctx: Context) -> Signal | None:
    """Gap of 0.3-1% that fails: a close back through the first 15 minutes' range against
    the gap, trading toward the previous close."""
    gap = _gap_pct(ctx)
    if gap is None or not GAP_MIN_PCT <= abs(gap) <= GAP_MAX_PCT:
        return None
    got = _first_out(ctx, 3, time(10, 30))
    if got is None:
        return None
    hi, lo, c, side = got
    if gap > 0 and side == "down" and red(c):
        return down(c, hi + BUFFER, f"Gap up {gap:.2f}% failed: trading back toward the close")
    if gap < 0 and side == "up" and green(c):
        return up(c, lo - BUFFER, f"Gap down {abs(gap):.2f}% failed: trading back up")
    return None


BREAKOUTS: tuple[Strategy, ...] = (
    Strategy("orb30", "30-minute range breakout", orb30, "First close outside 09:15-09:45"),
    Strategy("first_hour", "First-hour high / low break", first_hour, "Break of 09:15-10:15"),
    Strategy("inside_bar", "Inside bar breakout", inside_bar, "Close beyond the mother candle"),
    Strategy("nr7", "NR7 breakout", nr7, "Narrowest of seven candles, then a break"),
    Strategy("cpr_breakout", "Narrow CPR breakout", cpr_breakout, "Narrow CPR: first close out"),
    Strategy("pivot_break", "R1 / S1 pivot break", pivot_break, "First close beyond R1 or S1"),
    Strategy("round_retest", "Round 100 break + retest", round_retest, "Hold a broken 100s"),
    Strategy("donchian20", "20-candle high / low break", donchian20, "New 20-candle extreme"),
    Strategy("bb_squeeze", "Bollinger squeeze breakout", bb_squeeze, "Tight bands, then a break"),
    Strategy("gap_go", "Gap and go", gap_go, "A gap that holds and pushes on"),
    Strategy("gap_fill", "Gap fill", gap_fill, "A gap that fails, back toward the close"),
)
