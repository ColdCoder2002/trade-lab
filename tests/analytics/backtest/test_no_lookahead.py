"""Cutting future candles off must not change anything that happened before the cut."""

from decimal import Decimal

import pytest

from backend.analytics.backtest import run as engine
from backend.analytics.backtest.settings import Settings
from backend.analytics.backtest.types import Candle
from backend.analytics.strategy import library, signals
from backend.analytics.strategy.registry import Data
from backend.analytics.strategy.risk import PctTrail, Stop
from tests.helpers import synthetic


def candles_of(d: Data) -> list[Candle]:
    def q(v: float) -> Decimal:
        return Decimal(f"{v:.2f}")

    return [
        Candle(t, q(o), q(max(o, h, c)), q(min(o, lo, c)), q(c), v)
        for t, o, h, lo, c, v in zip(d.ts, d.open, d.high, d.low, d.close, d.volume, strict=True)
    ]


@pytest.mark.parametrize("sid", ["ema-20-50-cross", "rsi-30-70", "supertrend-10-3", "turtle-20-10"])
def test_truncating_keeps_earlier_trades(sid: str) -> None:
    full = synthetic(86400, 900, 1_600_000_000, 11)
    strategy = library.by_id(sid)
    assert strategy is not None
    settings = Settings(stop_loss=Stop(kind="pct", value=6), trailing=PctTrail(value=8))
    cut = 600

    def trades(d: Data) -> list[tuple[int, int, Decimal]]:
        sig = signals.evaluate(strategy, d)
        res = engine.run(candles_of(d), sig.entry, sig.exit, settings)
        return [(t.entry_ts, t.exit_ts, t.exit_price) for t in res.trades if not t.is_open]

    short = Data(
        full.ts[:cut],
        full.open[:cut],
        full.high[:cut],
        full.low[:cut],
        full.close[:cut],
        full.volume[:cut],
    )
    before = [t for t in trades(full) if t[1] < full.ts[cut - 1]]
    assert before, "test needs some trades"
    assert trades(short)[: len(before)] == before
