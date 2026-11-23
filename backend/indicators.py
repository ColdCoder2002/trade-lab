"""Technical indicators on float series (used for signals; money stays in Decimal).

Conventions follow TradingView and lib/indicators/indicators.ts so the chart and backtests agree:
EMA and Wilder averages are seeded with the SMA of the first n values; a value is None
until enough bars exist.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from math import sqrt

Series = list[float | None]

IST_OFFSET = timedelta(hours=5, minutes=30)


def _check(n: int) -> None:
    if n < 1:
        raise ValueError("period must be at least 1")


def sma(values: list[float], n: int) -> Series:
    _check(n)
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
    _check(n)
    out: Series = [None] * len(values)
    start = next((i for i, v in enumerate(values) if v is not None), None)
    if start is None or len(values) - start < n:
        return out
    seed = values[start : start + n]
    if any(v is None for v in seed):
        raise ValueError("gap inside series")
    prev = sum(v for v in seed if v is not None) / n
    out[start + n - 1] = prev
    for i in range(start + n, len(values)):
        v = values[i]
        if v is None:
            raise ValueError("gap inside series")
        prev = prev + alpha * (v - prev)
        out[i] = prev
    return out


def ema(values: Sequence[float | None], n: int) -> Series:
    return _smooth(values, n, 2 / (n + 1))


def rma(values: Sequence[float | None], n: int) -> Series:
    """Wilder's moving average (alpha = 1/n)."""
    return _smooth(values, n, 1 / n)


def rsi(closes: list[float], n: int = 14) -> Series:
    _check(n)
    out: Series = [None] * len(closes)
    if len(closes) <= n:
        return out
    gains: Series = [None]
    losses: Series = [None]
    for i in range(1, len(closes)):
        d = closes[i] - closes[i - 1]
        gains.append(max(d, 0.0))
        losses.append(max(-d, 0.0))
    g, lo = rma(gains, n), rma(losses, n)
    for i in range(n, len(closes)):
        gi, li = g[i], lo[i]
        if gi is None or li is None:
            continue
        out[i] = 100.0 if li == 0 else 100 - 100 / (1 + gi / li)
    return out


def _diff(a: Series, b: Series) -> Series:
    return [x - y if x is not None and y is not None else None for x, y in zip(a, b, strict=True)]


@dataclass(frozen=True)
class Macd:
    macd: Series
    signal: Series
    hist: Series


def macd(closes: list[float], fast: int = 12, slow: int = 26, signal: int = 9) -> Macd:
    if fast >= slow:
        raise ValueError("fast period must be shorter than slow period")
    f, s = ema(closes, fast), ema(closes, slow)
    line = _diff(f, s)
    sig = ema(line, signal)
    return Macd(line, sig, _diff(line, sig))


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


def true_range(highs: list[float], lows: list[float], closes: list[float]) -> list[float]:
    out: list[float] = []
    for i, (h, lo) in enumerate(zip(highs, lows, strict=True)):
        if i == 0:
            out.append(h - lo)
        else:
            pc = closes[i - 1]
            out.append(max(h - lo, abs(h - pc), abs(lo - pc)))
    return out


def atr(highs: list[float], lows: list[float], closes: list[float], n: int = 14) -> Series:
    return rma(true_range(highs, lows, closes), n)


@dataclass(frozen=True)
class Supertrend:
    line: Series
    up: list[bool | None]  # True = uptrend (line below price)


def supertrend(
    highs: list[float], lows: list[float], closes: list[float], n: int = 10, mult: float = 3.0
) -> Supertrend:
    a = atr(highs, lows, closes, n)
    size = len(closes)
    line: Series = [None] * size
    up: list[bool | None] = [None] * size
    fu = fl = 0.0  # final upper / lower bands
    trend_up = True
    started = False
    for i in range(size):
        ai = a[i]
        if ai is None:
            continue
        mid = (highs[i] + lows[i]) / 2
        bu, bl = mid + mult * ai, mid - mult * ai
        if not started:
            fu, fl, started = bu, bl, True
            trend_up = False  # TradingView starts in a downtrend
        else:
            pc = closes[i - 1]
            fu = bu if bu < fu or pc > fu else fu
            fl = bl if bl > fl or pc < fl else fl
            if trend_up and closes[i] < fl:
                trend_up = False
            elif not trend_up and closes[i] > fu:
                trend_up = True
        line[i] = fl if trend_up else fu
        up[i] = trend_up
    return Supertrend(line, up)


def _ist_day(ts: int) -> str:
    return (datetime.fromtimestamp(ts, UTC) + IST_OFFSET).date().isoformat()


def vwap(
    ts: list[int], highs: list[float], lows: list[float], closes: list[float], volumes: list[int]
) -> Series:
    """VWAP that resets each IST trading day (intraday candles only)."""
    out: Series = []
    day, pv, vol = "", 0.0, 0
    for t, h, lo, c, v in zip(ts, highs, lows, closes, volumes, strict=True):
        d = _ist_day(t)
        if d != day:
            day, pv, vol = d, 0.0, 0
        pv += (h + lo + c) / 3 * v
        vol += v
        out.append(pv / vol if vol > 0 else None)
    return out
