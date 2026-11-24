"""Shared test data builders."""

import math
import random
from datetime import UTC, date, datetime, timedelta
from typing import Any

from backend.analytics.strategy.library import above, num, px
from backend.analytics.strategy.registry import Data
from backend.analytics.strategy.schema import Compare, Strategy

OWNER = {"client_code": "OWNER1", "mpin": "1111", "totp": "123456"}
J = dict[str, Any]

# 09:15 IST on Mon 5 Jan 2026
SESSION_OPEN = int(datetime(2026, 1, 5, 3, 45, tzinfo=UTC).timestamp())


def trading_rows(n: int) -> list[list[object]]:
    """Angel-style daily rows ending today: a zig-zag between 80 and 120."""
    out: list[list[object]] = []
    d, i = date.today() - timedelta(days=int(n * 1.5)), 0
    while len(out) < n:
        if d.weekday() < 5:
            price = 100 + (i % 40) - 20 if (i // 40) % 2 else 100 - (i % 40) + 20
            out.append(
                [f"{d.isoformat()}T00:00:00+05:30", price, price + 1, price - 1, price, 1000]
            )
            i += 1
        d += timedelta(days=1)
    return out


def make_strategy(entry: J, exit: J | None = None, **extra: Any) -> Strategy:
    raw: J = {
        "id": "test-strategy",
        "name": "Test",
        "category": "trend",
        "timeframes": ["1D"],
        "entry": entry,
        "exit": exit or above(px(), num(1e6)),
    }
    return Strategy.model_validate(raw | extra)


def entry_cmp(s: Strategy | None) -> Compare:
    assert s is not None and isinstance(s.entry, Compare)
    return s.entry


def closes_data(closes: list[float], ts: list[int] | None = None) -> Data:
    n = len(closes)
    return Data(ts or list(range(n)), closes, closes, closes, closes, [100] * n)


def synthetic(step: int, n: int, start: int, seed: int) -> Data:
    """Random walk with a slow wave; deterministic for a seed."""
    rnd = random.Random(seed)  # noqa: S311 - test data, not crypto
    ts, o, h, lo, c, v = [], [], [], [], [], []
    p = 100.0
    for i in range(n):
        p *= 1 + rnd.gauss(0, 0.01) + 0.0005 * math.sin(i / 40)
        op = p * (1 + rnd.gauss(0, 0.003))
        ts.append(start + i * step)
        o.append(op)
        h.append(max(op, p) * (1 + abs(rnd.gauss(0, 0.004))))
        lo.append(min(op, p) * (1 - abs(rnd.gauss(0, 0.004))))
        c.append(p)
        v.append(rnd.randint(1000, 9000))
    return Data(ts, o, h, lo, c, v)


def intraday(days: int, seed: int = 7) -> Data:
    """15m candles, 25 per session from 09:15 IST."""
    ts = [SESSION_OPEN + d * 86400 + k * 900 for d in range(days) for k in range(25)]
    raw = synthetic(900, len(ts), 0, seed)
    return Data(ts, raw.open, raw.high, raw.low, raw.close, raw.volume)
