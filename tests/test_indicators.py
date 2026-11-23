"""Indicator values checked by hand (small inputs, worked out on paper)."""

from datetime import UTC, datetime

import pytest

from backend.analytics import indicators as ind


def approx(values: ind.Series, digits: int = 6) -> list[float | None]:
    return [None if v is None else round(v, digits) for v in values]


def test_sma() -> None:
    assert ind.sma([1, 2, 3, 4, 5], 3) == [None, None, 2, 3, 4]
    assert ind.sma([1, 2], 3) == [None, None]


def test_ema_seeded_with_sma() -> None:
    # k = 0.5: seed (2+4+6)/3 = 4, then 4 + 0.5*(8-4) = 6, 6 + 0.5*(10-6) = 8
    assert ind.ema([2, 4, 6, 8, 10], 3) == [None, None, 4, 6, 8]


def test_ema_skips_leading_none() -> None:
    assert ind.ema([None, None, 2, 4, 6, 8], 3) == [None, None, None, None, 4, 6]


def test_rma_is_wilder() -> None:
    # alpha 1/3: seed 4, then 4 + (10-4)/3 = 6
    assert ind.rma([2, 4, 6, 10], 3) == [None, None, 4, 6]


def test_bad_period() -> None:
    with pytest.raises(ValueError):
        ind.sma([1.0], 0)


def test_rsi_by_hand() -> None:
    closes = [10.0, 11, 10, 12, 11]
    # changes: +1 -1 +2 -1; n=2 -> seed gains (1+0)/2=0.5, losses (0+1)/2=0.5 -> RSI 50
    # i=3: g=(0.5+2)/2=1.25, l=0.25 -> 100-100/6
    # i=4: g=0.625, l=0.625 -> 50
    assert approx(ind.rsi(closes, 2)) == [None, None, 50.0, round(100 - 100 / 6, 6), 50.0]


def test_rsi_extremes() -> None:
    up = [float(100 + i) for i in range(20)]
    assert ind.rsi(up, 14)[14] == 100.0
    down = [float(100 - i) for i in range(20)]
    assert ind.rsi(down, 14)[19] == 0.0


def test_macd_by_hand() -> None:
    closes = [1.0, 2, 3, 4, 5, 6]
    m = ind.macd(closes, fast=2, slow=3, signal=2)
    # ema2: [-, 1.5, 2.5, 3.5, 4.5, 5.5]; ema3: [-, -, 2, 3, 4, 5] -> macd 0.5 from i=2
    assert m.macd == [None, None, 0.5, 0.5, 0.5, 0.5]
    assert m.signal == [None, None, None, 0.5, 0.5, 0.5]
    assert m.hist == [None, None, None, 0.0, 0.0, 0.0]


def test_macd_rejects_bad_periods() -> None:
    with pytest.raises(ValueError):
        ind.macd([1.0] * 40, fast=26, slow=12)


def test_bollinger_population_sd() -> None:
    b = ind.bollinger([2.0, 4, 6], n=3, mult=2)
    # mean 4, population sd sqrt(8/3)
    sd = (8 / 3) ** 0.5
    assert b.mid == [None, None, 4.0]
    assert approx(b.upper) == [None, None, round(4 + 2 * sd, 6)]
    assert approx(b.lower) == [None, None, round(4 - 2 * sd, 6)]


def test_true_range_and_atr() -> None:
    highs = [10.0, 12, 11]
    lows = [8.0, 9, 7]
    closes = [9.0, 11, 8]
    # TR0 = 2; TR1 = max(3, |12-9|, |9-9|) = 3; TR2 = max(4, |11-11|, |7-11|) = 4
    assert ind.true_range(highs, lows, closes) == [2, 3, 4]
    # ATR n=2: seed 2.5, then 2.5 + (4-2.5)/2 = 3.25
    assert ind.atr(highs, lows, closes, 2) == [None, 2.5, 3.25]


def test_supertrend_by_hand() -> None:
    highs = [10.0, 11, 12, 13, 9]
    lows = [9.0, 10, 11, 12, 7]
    closes = [9.5, 10.5, 11.5, 12.5, 7.5]
    st = ind.supertrend(highs, lows, closes, n=2, mult=1)
    # TR: 1, 1.5, 1.5, 1.5, max(2, 3.5, 5.5)=5.5
    # ATR(2): -, 1.25, 1.375, 1.4375, 3.46875
    # i=1: mid 10.5 -> upper 11.75, lower 9.25; start down -> line 11.75
    # i=2: mid 11.5 -> bu 12.875 (keep 11.75), bl 10.125; close 11.5 < 11.75 stays down
    # i=3: mid 12.5 -> bu 13.9375 keep 11.75 (prev close 11.5 not above); close 12.5 > 11.75 -> up
    #      bl 11.0625 > 10.125 -> lower 11.0625 -> line 11.0625
    # i=4: mid 8 -> bl 4.53125 < 11.0625 and prev close 12.5 not below -> keep 11.0625;
    #      close 7.5 < 11.0625 -> down; bu 11.46875 < 11.75 -> upper 11.46875
    assert st.up == [None, False, False, True, False]
    assert approx(st.line) == [None, 11.75, 11.75, 11.0625, 11.46875]


def test_vwap_resets_each_ist_day() -> None:
    # 09:15 IST on two days (03:45 UTC)
    d1 = int(datetime(2026, 1, 5, 3, 45, tzinfo=UTC).timestamp())
    d2 = int(datetime(2026, 1, 6, 3, 45, tzinfo=UTC).timestamp())
    ts = [d1, d1 + 900, d2]
    highs, lows, closes = [12.0, 15, 30], [9.0, 12, 27], [9.0, 12, 30]
    vols = [100, 300, 10]
    # typical: 10, 13, 29 -> (10*100 + 13*300)/400 = 12.25; day 2 resets -> 29
    assert ind.vwap(ts, highs, lows, closes, vols) == [10.0, 12.25, 29.0]
