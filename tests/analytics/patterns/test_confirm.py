from datetime import date, timedelta

import pytest

from backend.analytics.patterns import confirm_rules as lim
from backend.analytics.patterns.confirm import Confirmer, Values, count, passed
from backend.analytics.patterns.shapes import Bars
from backend.analytics.patterns.stats import Hit

N = 260
DAYS = [date(2025, 1, 1) + timedelta(days=k) for k in range(N)]


def rising() -> tuple[Bars, list[float]]:
    close = [100 + 0.1 * k for k in range(N)]
    high = [c + 1 for c in close]
    low = [c - 1 for c in close]
    high[-1], low[-1] = close[-1] + 2, close[-1] - 2  # last candle twice the usual range
    vol = [1000.0] * N
    vol[-1] = 3000.0
    return Bars([c - 0.05 for c in close], high, low, close), vol


def test_measures_every_check_on_the_pattern_day() -> None:
    b, vol = rising()
    delivery = [(d, 500, 4000) for d in DAYS[:-1]] + [(DAYS[-1], 1000, 6000)]
    market = [(d, 20000 + 10.0 * k) for k, d in enumerate(DAYS)]
    v = Confirmer(b, vol, DAYS, delivery, market).measure(Hit("hammer", N - 2, N - 1, "bull"))
    assert v.volume == 3.0
    assert v.delivery == 2.0 and v.delivery_pct == 60.0
    assert v.candle is not None and v.candle >= 1.9
    assert v.close is not None and v.dma is not None and v.close > v.dma
    assert v.level == pytest.approx(b.low[N - 2 - lim.LEVEL_N])
    assert v.level_away == pytest.approx((b.low[-1] - b.low[N - 62]) / b.low[-1] * 100, abs=0.01)
    assert v.rsi == 100.0  # only rises
    assert v.market is not None and v.market > 0
    # volume, delivery, candle, trend pass; support too far, RSI not oversold; market up
    assert passed(v, "bull") == [True, True, True, True, False, False, True]
    assert count(v, "bull") == 5
    # the same day read for a bearish pattern flips the direction checks
    assert passed(v, "bear") == [True, True, True, False, False, True, False]


def test_missing_data_is_none_not_a_fail() -> None:
    b, vol = rising()
    short = Confirmer(b, vol, DAYS).measure(Hit("hammer", 5, 6, "bull"))
    assert short.volume is None and short.dma is None and short.level is None
    assert short.delivery is None and short.market is None
    assert passed(short, "bull") == [None] * 7 and count(short, "bull") == 0


def test_neutral_patterns_only_count_volume_delivery_and_candle() -> None:
    v = Values(volume=2, delivery=2, candle=2, close=10, dma=5, level_away=1, rsi=20, market=3)
    assert passed(v, "neutral") == [True, True, True, None, None, None, None]
    assert count(v, "bull") == 7 and count(None, "bull") == 0


def test_limits_apply_at_read_time_and_values_round_trip() -> None:
    v = Values(volume=1.5, rsi=40.0, level_away=-2.9)
    assert Values.loads(v.dumps()) == v and Values.loads(None) is None
    assert "candle" not in v.dumps()  # missing values are not stored
    ok = passed(v, "bull")
    assert ok[0] is True and ok[4] is True and ok[5] is True  # limits are inclusive
    assert passed(Values(rsi=60.0), "bear")[5] is True
