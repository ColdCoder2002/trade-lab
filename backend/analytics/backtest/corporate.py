"""Find and fix split / bonus jumps in price history.

An unadjusted 1:2 split looks like a 50% overnight crash and would trigger false stops,
so overnight gaps that match a common split ratio are flagged in the report.
"""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from itertools import pairwise

from backend.analytics.backtest.charges import paise
from backend.analytics.backtest.run import ist_day
from backend.analytics.backtest.types import Candle

RATIOS = (
    Decimal("1.5"),
    Decimal(2),
    Decimal("2.5"),
    Decimal(3),
    Decimal(4),
    Decimal(5),
    Decimal(10),
)
TOLERANCE = Decimal("0.025")


@dataclass(frozen=True)
class SplitFlag:
    ts: int
    ratio: Decimal


def detect_splits(candles: list[Candle]) -> list[SplitFlag]:
    out = []
    for prev, cur in pairwise(candles):
        if cur.open <= 0 or prev.close <= 0:
            continue
        jump = prev.close / cur.open
        for r in RATIOS:
            if abs(jump / r - 1) <= TOLERANCE:
                out.append(SplitFlag(cur.ts, r))
                break
    return out


def adjust(candles: list[Candle], actions: tuple[tuple[date, Decimal], ...]) -> list[Candle]:
    """Divide prices (multiply volume) of candles before each ex-date by its ratio."""
    if not actions:
        return candles
    out = []
    for c in candles:
        day = ist_day(c.ts)
        k = Decimal(1)
        for ex_date, ratio in actions:
            if day < ex_date:
                k *= ratio
        if k == 1:
            out.append(c)
        else:
            out.append(
                Candle(
                    c.ts,
                    paise(c.open / k),
                    paise(c.high / k),
                    paise(c.low / k),
                    paise(c.close / k),
                    int(c.volume * k),
                )
            )
    return out
