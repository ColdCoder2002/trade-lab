"""Random but realistic Nifty days for strategy tests: 5-minute bars (trend, range and gap
days), and the strategy Context at every close built by the live code (decide.context)."""

import random
from collections.abc import Iterator
from datetime import date, datetime, timedelta

from backend.fno.backtest.strategy import Context
from backend.fno.calls import decide
from backend.services.series import Bar
from tests.fno.sim.helpers import IST, at

START = date(2025, 1, 6)  # a Monday
CANDLES = 75  # 09:15-15:30


def weekdays(n: int) -> list[date]:
    out: list[date] = []
    d = START
    while len(out) < n:
        if d.weekday() < 5:
            out.append(d)
        d += timedelta(days=1)
    return out


def session(rng: random.Random, d: date, open_: float) -> list[Bar]:
    """One day: a drift (up, down or none) plus noise, with the odd spike candle."""
    drift = rng.choice([-3.0, -1.5, 0.0, 0.0, 1.5, 3.0])
    sd = rng.uniform(6, 16)
    bars, price = [], open_
    for i in range(CANDLES):
        o = price
        c = o + drift + rng.gauss(0, sd) * (2.5 if rng.random() < 0.05 else 1)
        h = max(o, c) + abs(rng.gauss(0, sd / 2))
        lo = min(o, c) - abs(rng.gauss(0, sd / 2))
        ts = at(d, 9, 15) + 300 * i
        po, ph, pl, pc = (round(x * 100) for x in (o, h, lo, c))
        bars.append(Bar(ts, po, ph, pl, pc, 1000 + rng.randrange(500)))
        price = c
    return bars


def days(seed: int, n: int) -> list[list[Bar]]:
    rng = random.Random(seed)  # noqa: S311
    out, price = [], 25000.0
    for d in weekdays(n):
        gap = rng.gauss(0, 40) + (rng.choice([-120.0, 120.0]) if rng.random() < 0.2 else 0)
        bars = session(rng, d, price + gap)
        out.append(bars)
        price = bars[-1].c / 100
    return out


def contexts(sessions: list[list[Bar]], i: int, expiry_day: bool) -> Iterator[Context]:
    """Every 5-minute close of session i, with the two sessions before it as history."""
    bars = [b for s in sessions[max(0, i - 2) : i + 1] for b in s]
    day = datetime.fromtimestamp(sessions[i][0].ts, IST).date()
    for b in sessions[i]:
        ctx = decide.context(bars, bars, day, b.ts + 300, None, expiry_day, 0)
        if ctx is not None:
            yield ctx
