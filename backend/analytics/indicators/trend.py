"""Trend and volatility indicators."""

from dataclasses import dataclass

from backend.analytics.indicators.core import (
    Series,
    check_period,
    highest,
    lowest,
    rma,
    shift,
)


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


def psar(
    highs: list[float],
    lows: list[float],
    closes: list[float],
    start: float = 0.02,
    inc: float = 0.02,
    top: float = 0.2,
) -> Series:
    """Wilder's Parabolic SAR."""
    out: Series = [None] * len(closes)
    if len(closes) < 2:
        return out
    up = closes[1] >= closes[0]
    sar = lows[0] if up else highs[0]
    ep = highs[1] if up else lows[1]
    af = start
    out[1] = sar
    for i in range(2, len(closes)):
        sar += af * (ep - sar)
        if up:
            sar = min(sar, lows[i - 1], lows[i - 2])
            if lows[i] < sar:
                up, sar, ep, af = False, ep, lows[i], start
            elif highs[i] > ep:
                ep, af = highs[i], min(af + inc, top)
        else:
            sar = max(sar, highs[i - 1], highs[i - 2])
            if highs[i] > sar:
                up, sar, ep, af = True, ep, highs[i], start
            elif lows[i] < ep:
                ep, af = lows[i], min(af + inc, top)
        out[i] = sar
    return out


@dataclass(frozen=True)
class Dmi:
    plus: Series
    minus: Series
    adx: Series


def dmi(
    highs: list[float], lows: list[float], closes: list[float], di_len: int = 14, adx_len: int = 14
) -> Dmi:
    """Wilder's DMI / ADX, as TradingView's built-in."""
    plus_dm: Series = [None]
    minus_dm: Series = [None]
    tr: Series = [None]
    for i in range(1, len(closes)):
        up = highs[i] - highs[i - 1]
        down = lows[i - 1] - lows[i]
        plus_dm.append(up if up > down and up > 0 else 0.0)
        minus_dm.append(down if down > up and down > 0 else 0.0)
        pc = closes[i - 1]
        tr.append(max(highs[i] - lows[i], abs(highs[i] - pc), abs(lows[i] - pc)))
    trur, p_rma, m_rma = rma(tr, di_len), rma(plus_dm, di_len), rma(minus_dm, di_len)
    plus: Series = []
    minus: Series = []
    dx: Series = []
    for t, p, m in zip(trur, p_rma, m_rma, strict=True):
        if t is None or p is None or m is None or t == 0:
            plus.append(None)
            minus.append(None)
            dx.append(None)
            continue
        pi, mi = 100 * p / t, 100 * m / t
        plus.append(pi)
        minus.append(mi)
        dx.append(abs(pi - mi) / (pi + mi if pi + mi != 0 else 1))
    adx = [None if v is None else 100 * v for v in rma(dx, adx_len)]
    return Dmi(plus, minus, adx)


@dataclass(frozen=True)
class Aroon:
    up: Series
    down: Series


def aroon(highs: list[float], lows: list[float], n: int = 14) -> Aroon:
    check_period(n)
    up: Series = []
    down: Series = []
    for i in range(len(highs)):
        if i < n:
            up.append(None)
            down.append(None)
            continue
        hi = lo = i
        for j in range(i - n, i + 1):  # ties go to the most recent bar
            if highs[j] >= highs[hi]:
                hi = j
            if lows[j] <= lows[lo]:
                lo = j
        up.append(100 * (n - (i - hi)) / n)
        down.append(100 * (n - (i - lo)) / n)
    return Aroon(up, down)


@dataclass(frozen=True)
class Ichimoku:
    conversion: Series
    base: Series
    span_a: Series  # cloud values that sit under the current bar
    span_b: Series


def ichimoku(
    highs: list[float],
    lows: list[float],
    conv: int = 9,
    base_len: int = 26,
    span_b_len: int = 52,
    displacement: int = 26,
) -> Ichimoku:
    def mid(n: int) -> Series:
        hh, ll = highest(highs, n), lowest(lows, n)
        return [
            (h + lo) / 2 if h is not None and lo is not None else None
            for h, lo in zip(hh, ll, strict=True)
        ]

    c, b = mid(conv), mid(base_len)
    a = [
        (x + y) / 2 if x is not None and y is not None else None for x, y in zip(c, b, strict=True)
    ]
    k = displacement - 1  # TradingView plots the cloud displacement - 1 bars ahead
    return Ichimoku(c, b, shift(a, k), shift(mid(span_b_len), k))
