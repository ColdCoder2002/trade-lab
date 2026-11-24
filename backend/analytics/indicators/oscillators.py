"""Momentum oscillators."""

from dataclasses import dataclass

from backend.analytics.indicators.core import (
    Series,
    check_period,
    diff,
    ema,
    highest,
    lowest,
    rma,
    rolling,
    sma_n,
)


def rsi(closes: list[float], n: int = 14) -> Series:
    check_period(n)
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


@dataclass(frozen=True)
class Macd:
    macd: Series
    signal: Series
    hist: Series


def macd(closes: list[float], fast: int = 12, slow: int = 26, signal: int = 9) -> Macd:
    if fast >= slow:
        raise ValueError("fast period must be shorter than slow period")
    f, s = ema(closes, fast), ema(closes, slow)
    line = diff(f, s)
    sig = ema(line, signal)
    return Macd(line, sig, diff(line, sig))


def _stoch_raw(src: Series, hi: Series, lo: Series, n: int) -> Series:
    hh, ll = highest(hi, n), lowest(lo, n)
    out: Series = []
    for v, h, lo_ in zip(src, hh, ll, strict=True):
        if v is None or h is None or lo_ is None:
            out.append(None)
        else:
            out.append(0.0 if h == lo_ else 100 * (v - lo_) / (h - lo_))
    return out


@dataclass(frozen=True)
class Stoch:
    k: Series
    d: Series


def stochastic(
    highs: list[float],
    lows: list[float],
    closes: list[float],
    k_len: int = 14,
    k_smooth: int = 1,
    d_smooth: int = 3,
) -> Stoch:
    k = sma_n(_stoch_raw(list(closes), list(highs), list(lows), k_len), k_smooth)
    return Stoch(k, sma_n(k, d_smooth))


def stoch_rsi(
    closes: list[float],
    rsi_len: int = 14,
    stoch_len: int = 14,
    k_smooth: int = 3,
    d_smooth: int = 3,
) -> Stoch:
    r = rsi(closes, rsi_len)
    k = sma_n(_stoch_raw(r, r, r, stoch_len), k_smooth)
    return Stoch(k, sma_n(k, d_smooth))


def cci(src: list[float], n: int = 20) -> Series:
    def calc(w: list[float]) -> float:
        m = sum(w) / n
        md = sum(abs(v - m) for v in w) / n
        return 0.0 if md == 0 else (w[-1] - m) / (0.015 * md)

    return rolling(src, n, calc)


def williams_r(highs: list[float], lows: list[float], closes: list[float], n: int = 14) -> Series:
    hh, ll = highest(highs, n), lowest(lows, n)
    out: Series = []
    for c, h, lo in zip(closes, hh, ll, strict=True):
        if h is None or lo is None:
            out.append(None)
        else:
            out.append(0.0 if h == lo else 100 * (c - h) / (h - lo))
    return out


def roc(src: list[float], n: int = 9) -> Series:
    check_period(n)
    return [
        None if i < n or src[i - n] == 0 else 100 * (v - src[i - n]) / src[i - n]
        for i, v in enumerate(src)
    ]


def momentum(src: list[float], n: int = 10) -> Series:
    check_period(n)
    return [None if i < n else v - src[i - n] for i, v in enumerate(src)]


def awesome(highs: list[float], lows: list[float], fast: int = 5, slow: int = 34) -> Series:
    hl2 = [(h + lo) / 2 for h, lo in zip(highs, lows, strict=True)]
    return diff(sma_n(hl2, fast), sma_n(hl2, slow))
