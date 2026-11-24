"""Signal Board score (version 2): net evidence for a buy (or a sell) today, 0-100.

evidence = sum over fresh signals of freshness x proven weight
net      = evidence for this side - 0.7 x evidence for the other side (signals that disagree cancel)
score    = 100 x (1 - e^(-net / 4)) x (0.5 + 0.5 x families / 5)
- freshness: a signal that started on the last candle counts 1, then 0.8, 0.6, 0.4, 0.2
- proven weight: how that strategy did on this stock over its stored history
- families: trend, momentum, mean reversion, breakout, volume with a real signal (weight 0.5+)
Calibrated on the first full board (23 Nov 2026, 507 stocks): about 2% of buy rows reach 70.
v1 summed raw signals and gave most stocks 70-100; it is kept only in old board days.
"""

import math
from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass

SCORE_VERSION = 2
FAMILIES = ("trend", "momentum", "mean_reversion", "breakout", "volume")
FRESH_BARS = 5
MIN_TRADES = 5  # fewer closed trades than this: not enough history to judge
SCALE = 4.0
CONFLICT = 0.7
FAMILY_MIN = 0.5


@dataclass(frozen=True)
class Proven:
    trades: int
    win_rate_pct: float
    profit_factor: float | None  # None: no losing trade
    return_pct: float
    buy_hold_pct: float | None


@dataclass(frozen=True)
class Hit:
    strategy_id: str
    family: str
    age: int  # candles since the signal started (0 = on the last candle)
    proven: Proven | None


def fresh_age(flags: Sequence[bool], window: int = FRESH_BARS) -> int | None:
    """Candles since the flag last turned on, if that happened within `window` candles.

    A flag that stays on (e.g. "close above SMA 200") is a signal only on the day it starts.
    """
    n = len(flags)
    for age in range(min(window, n)):
        i = n - 1 - age
        if flags[i] and (i == 0 or not flags[i - 1]):
            return age
    return None


def freshness(age: int) -> float:
    return round(max(0.0, 1 - age / FRESH_BARS), 4)


def proven_weight(p: Proven | None) -> float:
    """0.05 (lost money on this stock) to 1 (strong record); 0.3 when the record is too short."""
    if p is None or p.trades < MIN_TRADES:
        return 0.3
    pf = 3.0 if p.profit_factor is None else p.profit_factor
    w = 0.5 + (pf - 1) * 0.5  # PF 1 -> 0.5, PF 2 -> 1
    if p.return_pct <= 0:
        w = min(w, 0.2)
    return round(max(0.05, min(1.0, w)), 4)


def weight(h: Hit) -> float:
    return freshness(h.age) * proven_weight(h.proven)


def evidence(hits: Sequence[Hit]) -> float:
    return sum(weight(h) for h in hits)


def families(hits: Sequence[Hit]) -> int:
    per: dict[str, float] = defaultdict(float)
    for h in hits:
        per[h.family] += weight(h)
    return sum(1 for f, w in per.items() if f in FAMILIES and w >= FAMILY_MIN)


def score(hits: Sequence[Hit], against: Sequence[Hit] = ()) -> int:
    net = max(0.0, evidence(hits) - CONFLICT * evidence(against))
    if net == 0:
        return 0
    return round(100 * (1 - math.exp(-net / SCALE)) * (0.5 + 0.5 * families(hits) / len(FAMILIES)))
