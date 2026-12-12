"""A hand-made simulator packet: Mon 5 Jan 2026, Nifty along a path the test chooses."""

from collections.abc import Callable, Mapping
from datetime import date
from typing import Any

from backend.fno.sim.day import SimDay
from tests.fno.sim.helpers import at

DAY = date(2026, 1, 5)
EXPIRY = date(2026, 1, 6)
LOT = 65
STEP = 50
OPEN = at(DAY, 9, 15)
SQUARE_OFF = at(DAY, 15, 15)
N = 375

Candle = tuple[float, float, float, float]  # o, h, l, c in rupees


def hm(h: int, m: int) -> int:
    return at(DAY, h, m)


def idx(h: int, m: int) -> int:
    return (hm(h, m) - OPEN) // 60


def path(points: Mapping[int, float], base: float = 26000.0) -> Callable[[int], Candle]:
    """Nifty steps to points[i] at minute i and stays there; each candle +/- 1 point wide."""

    def level(i: int) -> float:
        got = base
        for k in sorted(points):
            if k <= i:
                got = points[k]
        return got

    def candle(i: int) -> Candle:
        o, c = level(i - 1) if i else base, level(i)
        return o, max(o, c) + 1, min(o, c) - 1, c

    return candle


def make(
    candle: Callable[[int], Candle],
    overrides: dict[int, Candle] | None = None,
    levels: list[dict[str, Any]] | None = None,
) -> SimDay:
    rows = []
    for i in range(N):
        o, h, lo, c = (overrides or {}).get(i) or candle(i)
        rows.append([OPEN + 60 * i, *(round(x * 100) for x in (o, h, lo, c))])
    options = [
        {
            "token": f"{k}{opt}",
            "symbol": f"NIFTY{k}{opt}",
            "strike": k,
            "opt": opt,
            "real": False,
            "prev": None,
            "iv": None,
            "oi": None,
        }
        for k in range(25000, 27001, STEP)
        for opt in ("CE", "PE")
    ]
    prev = at(date(2026, 1, 2), 9, 15)
    payload: dict[str, Any] = {
        "v": 4,
        "day": DAY.isoformat(),
        "expiry": EXPIRY.isoformat(),
        "lot_size": LOT,
        "step": STEP,
        "rate": 0.065,
        "open_ts": OPEN,
        "close_ts": OPEN + 60 * N,
        "square_off_ts": SQUARE_OFF,
        "source": "model",
        "minutes": rows,
        "history": [[prev + 300 * i, 2590000, 2591000, 2589000, 2590000, 0] for i in range(75)],
        "iv": [0.12] * N,
        "options": options,
        "levels": levels or [],
    }
    return SimDay(payload)
