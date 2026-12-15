"""Shared pieces of the F&O strategies: the time window, the risk band (10-60 Nifty points),
the 2R target, and float series of the candles for the indicator-based rules."""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, time
from decimal import Decimal
from zoneinfo import ZoneInfo

from backend.fno.backtest.strategy import Candle, Context, Signal

IST = ZoneInfo("Asia/Kolkata")
MIN_RISK = Decimal(10)  # Nifty points
MAX_RISK = Decimal(60)
TARGET_R = 2
BUFFER = Decimal(5)  # points beyond a level or a candle's low / high
FIRST = time(9, 30)
LAST = time(14, 30)
NEAR = Decimal(5)  # "at a level": within this many points

SUPPORTS = ("PDL", "PDC", "ORL", "BC", "P", "S1", "S2", "SWING_L", "ROUND")
RESISTANCES = ("PDH", "PDC", "ORH", "TC", "P", "R1", "R2", "SWING_H", "ROUND")


def clock(ctx: Context) -> time:
    return datetime.fromtimestamp(ctx.now, IST).time()


def ready(ctx: Context, first: time = FIRST, last: time = LAST) -> bool:
    """No trade yet today and the clock inside the window."""
    return ctx.trades_today == 0 and bool(ctx.today) and first <= clock(ctx) <= last


def up(c: Candle, stop: Decimal, why: str) -> Signal | None:
    risk = c.close - stop
    if not MIN_RISK <= risk <= MAX_RISK:
        return None
    return Signal("CE", stop, c.close + risk * TARGET_R, why)


def down(c: Candle, stop: Decimal, why: str) -> Signal | None:
    risk = stop - c.close
    if not MIN_RISK <= risk <= MAX_RISK:
        return None
    return Signal("PE", stop, c.close - risk * TARGET_R, why)


def levels(ctx: Context, *kinds: str) -> list[tuple[str, Decimal]]:
    return [(k, p) for k in kinds for p in ctx.levels.get(k, ())]


def touched_support(ctx: Context, low: Decimal) -> tuple[str, Decimal] | None:
    """The highest support level that `low` reached (within NEAR) while the close held above."""
    hit = [(k, p) for k, p in levels(ctx, *SUPPORTS) if low <= p + NEAR and ctx.last.close > p]
    return max(hit, key=lambda x: x[1]) if hit else None


def touched_resistance(ctx: Context, high: Decimal) -> tuple[str, Decimal] | None:
    hit = [(k, p) for k, p in levels(ctx, *RESISTANCES) if high >= p - NEAR and ctx.last.close < p]
    return min(hit, key=lambda x: x[1]) if hit else None


def low_of(cs: Sequence[Candle]) -> Decimal:
    return min(c.low for c in cs)


def high_of(cs: Sequence[Candle]) -> Decimal:
    return max(c.high for c in cs)


def body(c: Candle) -> Decimal:
    return abs(c.close - c.open)


def green(c: Candle) -> bool:
    return c.close > c.open


def red(c: Candle) -> bool:
    return c.close < c.open


def dec(x: float) -> Decimal:
    return Decimal(str(round(x, 2)))


@dataclass(frozen=True)
class Floats:
    """The earlier sessions + today as float lists (indicators work on floats)."""

    candles: tuple[Candle, ...]
    opens: list[float]
    highs: list[float]
    lows: list[float]
    closes: list[float]


def floats(ctx: Context) -> Floats:
    cs = ctx.history + ctx.today
    return Floats(
        cs,
        [float(c.open) for c in cs],
        [float(c.high) for c in cs],
        [float(c.low) for c in cs],
        [float(c.close) for c in cs],
    )


def crossed_up(a: Sequence[float | None], b: Sequence[float | None]) -> bool:
    """Series a crossed above b on the last value."""
    if len(a) < 2 or len(b) < 2:
        return False
    a0, a1, b0, b1 = a[-2], a[-1], b[-2], b[-1]
    if a0 is None or a1 is None or b0 is None or b1 is None:
        return False
    return a0 <= b0 and a1 > b1


def crossed_down(a: Sequence[float | None], b: Sequence[float | None]) -> bool:
    return crossed_up(_neg(a), _neg(b))


def _neg(a: Sequence[float | None]) -> list[float | None]:
    return [None if x is None else -x for x in a]


def pivot_highs(cs: Sequence[Candle], n: int = 2) -> list[int]:
    """Indexes of confirmed swing highs (n candles lower on each side)."""
    return [
        i
        for i in range(n, len(cs) - n)
        if all(cs[i].high > cs[j].high for j in range(i - n, i))
        and all(cs[i].high >= cs[j].high for j in range(i + 1, i + 1 + n))
    ]


def pivot_lows(cs: Sequence[Candle], n: int = 2) -> list[int]:
    return [
        i
        for i in range(n, len(cs) - n)
        if all(cs[i].low < cs[j].low for j in range(i - n, i))
        and all(cs[i].low <= cs[j].low for j in range(i + 1, i + 1 + n))
    ]
