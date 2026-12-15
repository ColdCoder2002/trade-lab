"""Chart-pattern strategies (Step 7a, batch 4): double top / bottom, triangle, flag, trendline
break, the afternoon range break and an expiry-day opening range breakout. Plain first-guess
rules, one trade a day, 10-60 points risk, target 2R; the backtest decides."""

from datetime import datetime, time
from decimal import Decimal

from backend.fno.backtest.strategy import Candle, Context, Signal, Strategy
from backend.fno.strategies.common import (
    BUFFER,
    IST,
    down,
    high_of,
    low_of,
    pivot_highs,
    pivot_lows,
    ready,
    up,
)

LOOKBACK = 40
DOUBLE_GAP = 5  # candles between the two bottoms (tops)
DOUBLE_SAME_PCT = Decimal("0.1")  # the two bottoms within 0.1% of each other
DOUBLE_DEPTH = Decimal(20)  # neckline at least 20 points from the bottoms
TRI_N = 12
POLE_N = 4
POLE_MIN = Decimal(40)  # flag pole: a 40+ point move in 4 candles
FLAG_MIN, FLAG_MAX = 3, 8
MIDDAY = (time(11, 30), time(13, 0))


def _t(c: Candle) -> time:
    return datetime.fromtimestamp(c.ts, IST).time()


def _recent(ctx: Context) -> tuple[Candle, ...]:
    return (ctx.history + ctx.today)[-LOOKBACK:]


def double_bottom(ctx: Context) -> Signal | None:
    """Two lows at about the same price, then a close above the high between them (the
    neckline); double top is the mirror."""
    if not ready(ctx):
        return None
    cs = _recent(ctx)
    c, prev, body = cs[-1], cs[-2], cs[:-1]
    lows = pivot_lows(body)
    if len(lows) >= 2:
        i, j = lows[-2], lows[-1]
        a, b = cs[i].low, cs[j].low
        neck = high_of(cs[i : j + 1])
        if (
            j - i >= DOUBLE_GAP
            and abs(a - b) <= a * DOUBLE_SAME_PCT / 100
            and neck - max(a, b) >= DOUBLE_DEPTH
            and c.close > neck >= prev.close
            and all(x.close <= neck for x in cs[j:-1])
        ):
            return up(c, min(a, b) - BUFFER, f"Double bottom at {min(a, b)}, broke {neck}")
    highs = pivot_highs(body)
    if len(highs) >= 2:
        i, j = highs[-2], highs[-1]
        a, b = cs[i].high, cs[j].high
        neck = low_of(cs[i : j + 1])
        if (
            j - i >= DOUBLE_GAP
            and abs(a - b) <= a * DOUBLE_SAME_PCT / 100
            and min(a, b) - neck >= DOUBLE_DEPTH
            and c.close < neck <= prev.close
            and all(x.close >= neck for x in cs[j:-1])
        ):
            return down(c, max(a, b) + BUFFER, f"Double top at {max(a, b)}, broke {neck}")
    return None


def _slope(ys: list[Decimal]) -> Decimal:
    n = len(ys)
    mx = Decimal(n - 1) / 2
    my = sum(ys, Decimal(0)) / n
    num = sum(((Decimal(i) - mx) * (y - my) for i, y in enumerate(ys)), Decimal(0))
    den = sum(((Decimal(i) - mx) ** 2 for i in range(n)), Decimal(0))
    return num / den


def triangle(ctx: Context) -> Signal | None:
    """12 candles of falling highs and rising lows that narrow by half, then a close out."""
    if not ready(ctx):
        return None
    cs = (ctx.history + ctx.today)[-TRI_N - 1 :]
    if len(cs) <= TRI_N:
        return None
    w, c = cs[:-1], cs[-1]
    first, last = w[:4], w[-4:]
    if high_of(last) - low_of(last) > (high_of(first) - low_of(first)) / 2:
        return None
    if _slope([x.high for x in w]) >= 0 or _slope([x.low for x in w]) <= 0:
        return None
    if c.close > high_of(w):
        return up(c, low_of(last) - BUFFER, "Broke out of a triangle upward")
    if c.close < low_of(w):
        return down(c, high_of(last) + BUFFER, "Broke out of a triangle downward")
    return None


def flag(ctx: Context) -> Signal | None:
    """A sharp 4-candle move (the pole), 3-8 quiet candles that give back at most half of it
    (the flag), then a close past the flag in the pole's direction."""
    if not ready(ctx):
        return None
    cs = ctx.history + ctx.today
    c = cs[-1]
    for n in range(FLAG_MIN, FLAG_MAX + 1):
        if len(cs) < n + POLE_N + 1:
            break
        fl, pole = cs[-n - 1 : -1], cs[-n - 1 - POLE_N : -n - 1]
        move = pole[-1].close - pole[0].open
        top, bottom = high_of(pole), low_of(pole)
        if (
            move >= POLE_MIN
            and high_of(fl) <= top + 2
            and low_of(fl) >= top - move / 2
            and c.close > high_of(fl)
        ):
            return up(c, low_of(fl) - BUFFER, f"Bull flag after a {move} point move")
        if (
            -move >= POLE_MIN
            and low_of(fl) >= bottom - 2
            and high_of(fl) <= bottom - move / 2
            and c.close < low_of(fl)
        ):
            return down(c, high_of(fl) + BUFFER, f"Bear flag after a {-move} point move")
    return None


def trendline_break(ctx: Context) -> Signal | None:
    """A falling line through the last two swing highs, then a close above it (or a rising
    line through the last two swing lows, then a close below it)."""
    if not ready(ctx):
        return None
    cs = _recent(ctx)
    n = len(cs) - 1
    c, prev, body = cs[-1], cs[-2], cs[:-1]
    highs = pivot_highs(body)
    if len(highs) >= 2:
        i, j = highs[-2], highs[-1]
        a, b = cs[i].high, cs[j].high
        if b < a and n - j >= 3:
            step = (b - a) / (j - i)
            now, before = b + step * (n - j), b + step * (n - 1 - j)
            if prev.close <= before and c.close > now:
                stop = low_of(cs[-3:]) - BUFFER
                return up(c, stop, f"Broke a falling trendline ({now:.0f})")
    lows = pivot_lows(body)
    if len(lows) >= 2:
        i, j = lows[-2], lows[-1]
        a, b = cs[i].low, cs[j].low
        if b > a and n - j >= 3:
            step = (b - a) / (j - i)
            now, before = b + step * (n - j), b + step * (n - 1 - j)
            if prev.close >= before and c.close < now:
                stop = high_of(cs[-3:]) + BUFFER
                return down(c, stop, f"Broke a rising trendline ({now:.0f})")
    return None


def afternoon_break(ctx: Context) -> Signal | None:
    """The first close after 13:00 outside the 11:30-13:00 range; stop at its middle."""
    if not ready(ctx, first=time(13, 5)):
        return None
    a, b = MIDDAY
    mid_day = [x for x in ctx.today if a <= _t(x) < b]
    after = [x for x in ctx.today if _t(x) >= b]
    if len(mid_day) < 15 or not after:
        return None
    hi, lo = high_of(mid_day), low_of(mid_day)
    c, before, mid = after[-1], after[:-1], (hi + lo) / 2
    if c.close > hi and all(x.close <= hi for x in before):
        return up(c, mid, f"Broke the midday range high {hi}")
    if c.close < lo and all(x.close >= lo for x in before):
        return down(c, mid, f"Broke the midday range low {lo}")
    return None


def expiry_orb(ctx: Context) -> Signal | None:
    """Expiry day only: the first close outside the first 5-minute candle; stop at its middle.
    Nothing after 13:00 (premiums melt fast on expiry afternoons)."""
    if not ctx.expiry_day or not ready(ctx, first=time(9, 25), last=time(13, 0)):
        return None
    first, c, between = ctx.today[0], ctx.last, ctx.today[1:-1]
    if len(ctx.today) < 2:
        return None
    hi, lo = first.high, first.low
    mid = (hi + lo) / 2
    if c.close > hi and all(x.close <= hi for x in between):
        return up(c, mid, f"Expiry day: broke the first candle's high {hi}")
    if c.close < lo and all(x.close >= lo for x in between):
        return down(c, mid, f"Expiry day: broke the first candle's low {lo}")
    return None


PATTERNS: tuple[Strategy, ...] = (
    Strategy("double_bottom", "Double bottom / top", double_bottom, "Two equal lows, neck break"),
    Strategy("triangle", "Triangle breakout", triangle, "Narrowing range, then a break"),
    Strategy("flag", "Bull / bear flag", flag, "Sharp move, quiet pause, then onward"),
    Strategy("trendline_break", "Trendline break", trendline_break, "Close through a swing line"),
    Strategy("afternoon_break", "Afternoon range break", afternoon_break, "Break 11:30-13:00"),
    Strategy("expiry_orb", "Expiry day 5-min ORB", expiry_orb, "Expiry only, till 13:00"),
)
