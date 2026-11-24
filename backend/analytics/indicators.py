"""Technical indicators on float series (used for signals; money stays in Decimal).

Conventions follow TradingView and lib/indicators/indicators.ts so the chart and backtests agree:
EMA and Wilder averages are seeded with the SMA of the first n values; a value is None
until enough bars exist.
"""

from collections.abc import Callable, Sequence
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


# ---- More indicators for strategies (same formulas as lib/indicators/indicators.ts). ----


def _rolling(values: Sequence[float | None], n: int, fn: Callable[[list[float]], float]) -> Series:
    _check(n)
    out: Series = [None] * len(values)
    for i in range(n - 1, len(values)):
        win = values[i - n + 1 : i + 1]
        if all(v is not None for v in win):
            out[i] = fn([v for v in win if v is not None])
    return out


def sma_n(values: Sequence[float | None], n: int) -> Series:
    """SMA over a series that may start with Nones."""
    return _rolling(values, n, lambda w: sum(w) / n)


def wma(values: Sequence[float | None], n: int) -> Series:
    denom = n * (n + 1) / 2
    return _rolling(values, n, lambda w: sum(v * (j + 1) for j, v in enumerate(w)) / denom)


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
    _check(n)
    out: Series = [None] * len(values)
    for i in range(n - 1, len(values)):
        vol = sum(volumes[i - n + 1 : i + 1])
        if vol > 0:
            pv = sum(values[j] * volumes[j] for j in range(i - n + 1, i + 1))
            out[i] = pv / vol
    return out


def stdev(values: Sequence[float | None], n: int) -> Series:
    def sd(w: list[float]) -> float:
        m = sum(w) / n
        return sqrt(sum((v - m) ** 2 for v in w) / n)

    return _rolling(values, n, sd)


def highest(values: Sequence[float | None], n: int) -> Series:
    return _rolling(values, n, max)


def lowest(values: Sequence[float | None], n: int) -> Series:
    return _rolling(values, n, min)


def _rsum(values: Sequence[float | None], n: int) -> Series:
    return _rolling(values, n, sum)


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

    return _rolling(src, n, calc)


def williams_r(highs: list[float], lows: list[float], closes: list[float], n: int = 14) -> Series:
    hh, ll = highest(highs, n), lowest(lows, n)
    out: Series = []
    for c, h, lo in zip(closes, hh, ll, strict=True):
        if h is None or lo is None:
            out.append(None)
        else:
            out.append(0.0 if h == lo else 100 * (c - h) / (h - lo))
    return out


def typical(highs: list[float], lows: list[float], closes: list[float]) -> list[float]:
    return [(h + lo + c) / 3 for h, lo, c in zip(highs, lows, closes, strict=True)]


def mfi(
    highs: list[float], lows: list[float], closes: list[float], volumes: list[int], n: int = 14
) -> Series:
    tp = typical(highs, lows, closes)
    up: Series = [None]
    dn: Series = [None]
    for i in range(1, len(tp)):
        flow = tp[i] * volumes[i]
        up.append(flow if tp[i] > tp[i - 1] else 0.0)
        dn.append(flow if tp[i] < tp[i - 1] else 0.0)
    u, d = _rsum(up, n), _rsum(dn, n)
    out: Series = []
    for x, y in zip(u, d, strict=True):
        if x is None or y is None:
            out.append(None)
        else:
            out.append(100.0 if y == 0 else 100 - 100 / (1 + x / y))
    return out


def obv(closes: list[float], volumes: list[int]) -> list[float]:
    total = 0.0
    out: list[float] = []
    for i, c in enumerate(closes):
        if i > 0:
            if c > closes[i - 1]:
                total += volumes[i]
            elif c < closes[i - 1]:
                total -= volumes[i]
        out.append(total)
    return out


def roc(src: list[float], n: int = 9) -> Series:
    _check(n)
    return [
        None if i < n or src[i - n] == 0 else 100 * (v - src[i - n]) / src[i - n]
        for i, v in enumerate(src)
    ]


def momentum(src: list[float], n: int = 10) -> Series:
    _check(n)
    return [None if i < n else v - src[i - n] for i, v in enumerate(src)]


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
    _check(n)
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


def _money_flow_volume(h: float, lo: float, c: float, v: int) -> float:
    return 0.0 if h == lo else (2 * c - lo - h) / (h - lo) * v


def cmf(
    highs: list[float], lows: list[float], closes: list[float], volumes: list[int], n: int = 20
) -> Series:
    mfv = _rsum([_money_flow_volume(*x) for x in zip(highs, lows, closes, volumes, strict=True)], n)
    vol = _rsum([float(v) for v in volumes], n)
    return [None if x is None or not y else x / y for x, y in zip(mfv, vol, strict=True)]


def awesome(highs: list[float], lows: list[float], fast: int = 5, slow: int = 34) -> Series:
    hl2 = [(h + lo) / 2 for h, lo in zip(highs, lows, strict=True)]
    return _diff(sma_n(hl2, fast), sma_n(hl2, slow))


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


def bb_width(b: Bands) -> Series:
    """Bollinger band width as % of the middle band."""
    return [
        (u - lo) / m * 100 if u is not None and lo is not None and m else None
        for m, u, lo in zip(b.mid, b.upper, b.lower, strict=True)
    ]


@dataclass(frozen=True)
class Ichimoku:
    conversion: Series
    base: Series
    span_a: Series  # cloud values that sit under the current bar
    span_b: Series


def _shift(values: Series, k: int) -> Series:
    return [values[i - k] if i >= k else None for i in range(len(values))]


def ichimoku(
    highs: list[float],
    lows: list[float],
    conv: int = 9,
    base_len: int = 26,
    span_b_len: int = 52,
    displacement: int = 26,
) -> Ichimoku:
    def mid(n: int) -> Series:
        return donchian(highs, lows, n).mid

    c, b = mid(conv), mid(base_len)
    a = [
        (x + y) / 2 if x is not None and y is not None else None for x, y in zip(c, b, strict=True)
    ]
    k = displacement - 1  # TradingView plots the cloud displacement - 1 bars ahead
    return Ichimoku(c, b, _shift(a, k), _shift(mid(span_b_len), k))


def minute_of_day(ts: int) -> int:
    t = datetime.fromtimestamp(ts, UTC) + IST_OFFSET
    return t.hour * 60 + t.minute


@dataclass(frozen=True)
class Range:
    high: Series
    low: Series


def opening_range(ts: list[int], highs: list[float], lows: list[float], minutes: int = 15) -> Range:
    """High / low of the first `minutes` of each IST session; known from the first bar after it."""
    end = 9 * 60 + 15 + minutes
    hi: Series = []
    lo: Series = []
    day = ""
    h = lo_ = 0.0
    for t, bh, bl in zip(ts, highs, lows, strict=True):
        d = _ist_day(t)
        if d != day:
            day, h, lo_ = d, bh, bl
        elif minute_of_day(t) < end:
            h, lo_ = max(h, bh), min(lo_, bl)
        if minute_of_day(t) >= end:
            hi.append(h)
            lo.append(lo_)
        else:
            hi.append(None)
            lo.append(None)
    return Range(hi, lo)


@dataclass(frozen=True)
class Pivots:
    p: Series
    r1: Series
    s1: Series
    r2: Series
    s2: Series


def pivots(ts: list[int], highs: list[float], lows: list[float], closes: list[float]) -> Pivots:
    """Classic floor pivots from the previous session (previous bar on daily or weekly candles)."""
    size = len(closes)
    out: dict[str, Series] = {k: [None] * size for k in ("p", "r1", "s1", "r2", "s2")}
    day = ""
    prev: tuple[float, float, float] | None = None  # previous session high, low, close
    cur = (0.0, 0.0, 0.0)
    for i, t in enumerate(ts):
        d = _ist_day(t)
        if d != day:
            if day:
                prev = cur
            day, cur = d, (highs[i], lows[i], closes[i])
        else:
            cur = (max(cur[0], highs[i]), min(cur[1], lows[i]), closes[i])
        if prev is None:
            continue
        h, lo, c = prev
        p = (h + lo + c) / 3
        out["p"][i], out["r1"][i], out["s1"][i] = p, 2 * p - lo, 2 * p - h
        out["r2"][i], out["s2"][i] = p + (h - lo), p - (h - lo)
    return Pivots(out["p"], out["r1"], out["s1"], out["r2"], out["s2"])
