"""Bands and channels."""

from dataclasses import dataclass
from math import sqrt

from backend.analytics.indicators.core import (
    Series,
    ema,
    highest,
    lowest,
    sma,
)
from backend.analytics.indicators.trend import atr


@dataclass(frozen=True)
class Bands:
    mid: Series
    upper: Series
    lower: Series


def bollinger(closes: list[float], n: int = 20, mult: float = 2.0) -> Bands:
    """SMA +/- mult * population standard deviation."""
    mid = sma(closes, n)
    upper: Series = [None] * len(closes)
    lower: Series = [None] * len(closes)
    for i, m in enumerate(mid):
        if m is None:
            continue
        win = closes[i - n + 1 : i + 1]
        sd = sqrt(sum((v - m) ** 2 for v in win) / n)
        upper[i], lower[i] = m + mult * sd, m - mult * sd
    return Bands(mid, upper, lower)


def bb_width(b: Bands) -> Series:
    """Bollinger band width as % of the middle band."""
    return [
        (u - lo) / m * 100 if u is not None and lo is not None and m else None
        for m, u, lo in zip(b.mid, b.upper, b.lower, strict=True)
    ]


def donchian(highs: list[float], lows: list[float], n: int = 20) -> Bands:
    upper, lower = highest(highs, n), lowest(lows, n)
    mid = [
        (u + lo) / 2 if u is not None and lo is not None else None
        for u, lo in zip(upper, lower, strict=True)
    ]
    return Bands(mid, upper, lower)


def keltner(
    highs: list[float],
    lows: list[float],
    closes: list[float],
    n: int = 20,
    mult: float = 2.0,
    atr_len: int = 10,
) -> Bands:
    """EMA of close +/- mult * ATR (TradingView's default uses ATR 10)."""
    mid = ema(closes, n)
    a = atr(highs, lows, closes, atr_len)
    upper: Series = []
    lower: Series = []
    for m, r in zip(mid, a, strict=True):
        upper.append(m + mult * r if m is not None and r is not None else None)
        lower.append(m - mult * r if m is not None and r is not None else None)
    return Bands(mid, upper, lower)
