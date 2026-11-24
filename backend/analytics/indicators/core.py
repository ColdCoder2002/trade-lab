"""Shared helpers and basic averages for indicator series (None = not enough bars yet)."""

from collections.abc import Callable, Sequence
from datetime import UTC, datetime, timedelta
from math import sqrt

Series = list[float | None]

IST_OFFSET = timedelta(hours=5, minutes=30)


def check_period(n: int) -> None:
    if n < 1:
        raise ValueError("period must be at least 1")


def sma(values: list[float], n: int) -> Series:
    check_period(n)
    out: Series = [None] * len(values)
    total = 0.0
    for i, v in enumerate(values):
        total += v
        if i >= n:
            total -= values[i - n]
        if i >= n - 1:
            out[i] = total / n
    return out


def _smooth(values: Sequence[float | None], n: int, alpha: float) -> Series:
    """Exponential smoothing that skips leading Nones and seeds with an SMA."""
    check_period(n)
    out: Series = [None] * len(values)
    start = next((i for i, v in enumerate(values) if v is not None), None)
    if start is None or len(values) - start < n:
        return out
    prev = sum(v for v in values[start : start + n] if v is not None) / n
    out[start + n - 1] = prev
    for i in range(start + n, len(values)):
        v = values[i]
        if v is None:
            continue  # gaps keep the last value, like the chart
        prev = prev + alpha * (v - prev)
        out[i] = prev
    return out


def ema(values: Sequence[float | None], n: int) -> Series:
    return _smooth(values, n, 2 / (n + 1))


def rma(values: Sequence[float | None], n: int) -> Series:
    """Wilder's moving average (alpha = 1/n)."""
    return _smooth(values, n, 1 / n)


def diff(a: Series, b: Series) -> Series:
    return [x - y if x is not None and y is not None else None for x, y in zip(a, b, strict=True)]


def rolling(values: Sequence[float | None], n: int, fn: Callable[[list[float]], float]) -> Series:
    check_period(n)
    out: Series = [None] * len(values)
    for i in range(n - 1, len(values)):
        win = values[i - n + 1 : i + 1]
        if all(v is not None for v in win):
            out[i] = fn([v for v in win if v is not None])
    return out


def sma_n(values: Sequence[float | None], n: int) -> Series:
    """SMA over a series that may start with Nones."""
    return rolling(values, n, lambda w: sum(w) / n)


def stdev(values: Sequence[float | None], n: int) -> Series:
    def sd(w: list[float]) -> float:
        m = sum(w) / n
        return sqrt(sum((v - m) ** 2 for v in w) / n)

    return rolling(values, n, sd)


def highest(values: Sequence[float | None], n: int) -> Series:
    return rolling(values, n, max)


def lowest(values: Sequence[float | None], n: int) -> Series:
    return rolling(values, n, min)


def rolling_sum(values: Sequence[float | None], n: int) -> Series:
    return rolling(values, n, sum)


def shift(values: Series, k: int) -> Series:
    return [values[i - k] if i >= k else None for i in range(len(values))]


def typical(highs: list[float], lows: list[float], closes: list[float]) -> list[float]:
    return [(h + lo + c) / 3 for h, lo, c in zip(highs, lows, closes, strict=True)]


def ist_day(ts: int) -> str:
    return (datetime.fromtimestamp(ts, UTC) + IST_OFFSET).date().isoformat()


def minute_of_day(ts: int) -> int:
    t = datetime.fromtimestamp(ts, UTC) + IST_OFFSET
    return t.hour * 60 + t.minute
