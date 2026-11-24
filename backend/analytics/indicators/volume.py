"""Volume-based indicators."""

from backend.analytics.indicators.core import (
    Series,
    ist_day,
    rolling_sum,
    typical,
)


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
    u, d = rolling_sum(up, n), rolling_sum(dn, n)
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


def _money_flow_volume(h: float, lo: float, c: float, v: int) -> float:
    return 0.0 if h == lo else (2 * c - lo - h) / (h - lo) * v


def cmf(
    highs: list[float], lows: list[float], closes: list[float], volumes: list[int], n: int = 20
) -> Series:
    mfv = rolling_sum(
        [_money_flow_volume(*x) for x in zip(highs, lows, closes, volumes, strict=True)], n
    )
    vol = rolling_sum([float(v) for v in volumes], n)
    return [None if x is None or not y else x / y for x, y in zip(mfv, vol, strict=True)]


def vwap(
    ts: list[int], highs: list[float], lows: list[float], closes: list[float], volumes: list[int]
) -> Series:
    """VWAP that resets each IST trading day (intraday candles only)."""
    out: Series = []
    day, pv, vol = "", 0.0, 0
    for t, h, lo, c, v in zip(ts, highs, lows, closes, volumes, strict=True):
        d = ist_day(t)
        if d != day:
            day, pv, vol = d, 0.0, 0
        pv += (h + lo + c) / 3 * v
        vol += v
        out.append(pv / vol if vol > 0 else None)
    return out
