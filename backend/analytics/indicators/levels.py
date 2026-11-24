"""Intraday levels: opening range and floor pivots."""

from dataclasses import dataclass

from backend.analytics.indicators.core import (
    Series,
    ist_day,
    minute_of_day,
)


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
        d = ist_day(t)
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
        d = ist_day(t)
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
