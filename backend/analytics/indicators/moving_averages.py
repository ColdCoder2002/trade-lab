"""Weighted and multi-stage moving averages."""

from collections.abc import Sequence
from math import sqrt

from backend.analytics.indicators.core import (
    Series,
    check_period,
    ema,
    rolling,
)


def wma(values: Sequence[float | None], n: int) -> Series:
    denom = n * (n + 1) / 2
    return rolling(values, n, lambda w: sum(v * (j + 1) for j, v in enumerate(w)) / denom)


def hma(values: Sequence[float | None], n: int) -> Series:
    half = wma(values, max(1, n // 2))
    full = wma(values, n)
    raw = [
        2 * h - f if h is not None and f is not None else None
        for h, f in zip(half, full, strict=True)
    ]
    return wma(raw, max(1, round(sqrt(n))))


def dema(values: Sequence[float | None], n: int) -> Series:
    e1 = ema(values, n)
    e2 = ema(e1, n)
    return [
        2 * a - b if a is not None and b is not None else None for a, b in zip(e1, e2, strict=True)
    ]


def tema(values: Sequence[float | None], n: int) -> Series:
    e1 = ema(values, n)
    e2 = ema(e1, n)
    e3 = ema(e2, n)
    return [
        3 * a - 3 * b + c if a is not None and b is not None and c is not None else None
        for a, b, c in zip(e1, e2, e3, strict=True)
    ]


def vwma(values: list[float], volumes: list[int], n: int) -> Series:
    check_period(n)
    out: Series = [None] * len(values)
    for i in range(n - 1, len(values)):
        vol = sum(volumes[i - n + 1 : i + 1])
        if vol > 0:
            pv = sum(values[j] * volumes[j] for j in range(i - n + 1, i + 1))
            out[i] = pv / vol
    return out
