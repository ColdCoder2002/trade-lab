"""Strategy indicators checked by hand (small inputs, worked out on paper)."""

from datetime import UTC, datetime

from backend.analytics import indicators as ind


def approx(values: ind.Series, digits: int = 4) -> list[float | None]:
    return [None if v is None else round(v, digits) for v in values]


def ist(day: int, hh: int, mm: int) -> int:
    """Epoch of hh:mm IST on 2026-01-day."""
    return int(datetime(2026, 1, day, hh, mm, tzinfo=UTC).timestamp()) - (5 * 3600 + 1800)


def test_smoothing_skips_gaps_like_the_chart() -> None:
    # seed 4, gap stays None, then 4 + 0.5 * (10 - 4) = 7
    assert ind.ema([2, 4, 6, None, 10], 3) == [None, None, 4, None, 7]


def test_wma() -> None:
    # (1*1 + 2*2 + 3*3) / 6, (2 + 6 + 12) / 6
    assert approx(ind.wma([1, 2, 3, 4], 3)) == [None, None, round(14 / 6, 4), round(20 / 6, 4)]


def test_hma_has_no_lag_on_a_straight_line() -> None:
    # wma2 = i + 2/3, wma4 = i, raw = i + 4/3, wma2(raw) = i + 1 = value
    assert approx(ind.hma([float(v) for v in range(1, 9)], 4)) == [None] * 4 + [5, 6, 7, 8]


def test_dema_and_tema() -> None:
    # k = 2/3. ema1: -, 3, 5, 7, 9; ema2: -, -, 4, 6, 8; ema3: -, -, -, 5, 7
    assert approx(ind.dema([2, 4, 6, 8, 10], 2)) == [None, None, 6, 8, 10]
    assert approx(ind.tema([2, 4, 6, 8, 10], 2)) == [None, None, None, 8, 10]
    assert ind.dema([5.0] * 6, 3)[-1] == 5.0


def test_vwma() -> None:
    # (10 + 20) / 2; (20*1 + 30*2) / 3
    assert approx(ind.vwma([10, 20, 30], [1, 1, 2], 2)) == [None, 15, round(80 / 3, 4)]


def test_stdev_highest_lowest() -> None:
    assert ind.stdev([2, 4, 4, 4, 5, 5, 7, 9], 8)[-1] == 2.0
    assert ind.highest([3, 1, 4, 1, 5], 3) == [None, None, 4, 4, 5]
    assert ind.lowest([3, 1, 4, 1, 5], 3) == [None, None, 1, 1, 1]


H = [10.0, 12, 11, 13]
L = [8.0, 9, 7, 10]
CL = [9.0, 11, 8, 12]


def test_stochastic() -> None:
    st = ind.stochastic(H, L, CL, k_len=3, k_smooth=1, d_smooth=2)
    # i2: (8-7)/(12-7) = 20; i3: (12-7)/(13-7) = 83.33; d = (20 + 83.33) / 2
    assert approx(st.k) == [None, None, 20, 83.3333]
    assert approx(st.d) == [None, None, None, 51.6667]


def test_stoch_rsi_range() -> None:
    closes = [float(100 + (i % 7) - (i % 3)) for i in range(60)]
    r = ind.stoch_rsi(closes)
    vals = [v for v in r.k if v is not None]
    assert vals and all(0 <= v <= 100 for v in vals)


def test_williams_r() -> None:
    # i2: 100*(8-12)/5 = -80; i3: 100*(12-13)/6
    assert approx(ind.williams_r(H, L, CL, 3)) == [None, None, -80, -16.6667]


def test_cci() -> None:
    # mean 2, mean deviation 2/3 -> (3-2) / (0.015 * 2/3) = 100
    assert approx(ind.cci([1, 2, 3], 3)) == [None, None, 100]


def test_mfi() -> None:
    tp = [10.0, 11, 10.5, 12]
    # flows: +1100, -2100, +1200. i2: 100 - 100/(1 + 1100/2100); i3: 100 - 100/(1 + 1200/2100)
    got = ind.mfi(tp, tp, tp, [100, 100, 200, 100], 2)
    assert approx(got) == [None, None, 34.375, round(100 - 100 * 21 / 33, 4)]


def test_obv_roc_momentum() -> None:
    assert ind.obv([10, 11, 11, 9], [5, 6, 7, 8]) == [0, 6, 6, -2]
    assert approx(ind.roc([10, 11, 12], 1)) == [None, 10, round(100 / 11, 4)]
    assert ind.momentum([10, 11, 13], 2) == [None, None, 3]


def test_dmi_adx() -> None:
    highs = [10.0, 11, 12, 11]
    lows = [9.0, 9.5, 10, 9]
    closes = [9.5, 10.5, 11.5, 9.5]
    # +DM 1,1,0; -DM 0,0,1; TR 1.5,2,2.5 -> RMA(2): TR 1.75, 2.125; +DM 1, 0.5; -DM 0, 0.5
    # +DI 57.14, 23.53; -DI 0, 23.53; DX 1, 0 -> ADX (RMA 2) = 50
    d = ind.dmi(highs, lows, closes, 2, 2)
    assert approx(d.plus) == [None, None, 57.1429, 23.5294]
    assert approx(d.minus) == [None, None, 0, 23.5294]
    assert approx(d.adx) == [None, None, None, 50]


def test_aroon() -> None:
    a = ind.aroon([1.0, 3, 2, 2], [5.0, 4, 6, 3], 2)
    assert a.up == [None, None, 50, 0]
    assert a.down == [None, None, 50, 100]


def test_cmf() -> None:
    # bar 1: close at high -> +100; bar 2: close at low -> -300; (100 - 300) / 400
    assert ind.cmf([10.0, 10], [0.0, 0], [10.0, 0], [100, 300], 2) == [None, -0.5]


def test_awesome() -> None:
    v = [1.0, 2, 4]
    assert ind.awesome(v, v, 1, 2) == [None, 0.5, 1]


def test_psar_by_hand() -> None:
    highs = [10.0, 11, 12, 11]
    lows = [8.0, 9, 10, 7]
    closes = [9.0, 10.5, 11, 7.5]
    # up from bar 1: SAR 8, EP 11. bar 2: 8.06 capped by lows -> 8, EP 12, AF .04
    # bar 3: 8.16; low 7 breaks it -> reverse to the EP 12
    assert approx(ind.psar(highs, lows, closes)) == [None, 8, 8, 12]


def test_donchian_and_keltner() -> None:
    d = ind.donchian([1.0, 3, 2], [0.0, 1, 1], 2)
    assert (d.upper, d.lower, d.mid) == ([None, 3, 3], [None, 0, 1], [None, 1.5, 2])
    k = ind.keltner([10.0, 12, 11], [8.0, 9, 7], [9.0, 11, 8], n=2, mult=1, atr_len=2)
    # EMA2: 10, 10 + 2/3*(8-10); ATR2: 2.5, 3.25
    assert approx(k.mid) == [None, 10, 8.6667]
    assert approx(k.upper) == [None, 12.5, 11.9167]
    assert approx(k.lower) == [None, 7.5, 5.4167]


def test_bollinger_width() -> None:
    b = ind.bollinger([2.0, 4, 6], n=3, mult=2)
    # (4 * sd) / 4 * 100
    assert approx(ind.bb_width(b)) == [None, None, round((8 / 3) ** 0.5 * 100, 4)]


def test_ichimoku_cloud_is_displaced() -> None:
    r = ind.ichimoku(
        [4.0, 6, 5, 7], [2.0, 2, 3, 5], conv=1, base_len=2, span_b_len=2, displacement=2
    )
    assert r.conversion == [3, 4, 4, 6]
    assert r.base == [None, 4, 4, 5]
    # span A (4, 4, 5.5) and B (4, 4, 5) drawn 1 bar ahead
    assert r.span_a == [None, None, 4, 4]
    assert r.span_b == [None, None, 4, 4]


def test_minute_of_day_is_ist() -> None:
    assert ind.minute_of_day(ist(5, 9, 15)) == 555


def test_opening_range() -> None:
    ts = [ist(5, 9, 15), ist(5, 9, 30), ist(5, 9, 45), ist(6, 9, 15), ist(6, 9, 30)]
    highs = [10.0, 12, 11, 20, 21]
    lows = [9.0, 8, 10, 19, 18]
    r15 = ind.opening_range(ts, highs, lows, 15)
    assert r15.high == [None, 10, 10, None, 20]
    assert r15.low == [None, 9, 9, None, 19]
    r30 = ind.opening_range(ts, highs, lows, 30)
    assert r30.high == [None, None, 12, None, None]
    assert r30.low == [None, None, 8, None, None]


def test_pivots_daily_and_intraday() -> None:
    # previous session H 110, L 90, C 100 -> P 100, R1 110, S1 90, R2 120, S2 80
    daily = ind.pivots([ist(5, 9, 15), ist(6, 9, 15)], [110.0, 1], [90.0, 1], [100.0, 1])
    assert (daily.p, daily.r1, daily.s1) == ([None, 100], [None, 110], [None, 90])
    assert (daily.r2, daily.s2) == ([None, 120], [None, 80])
    ts = [ist(5, 9, 15), ist(5, 14, 15), ist(6, 9, 15), ist(6, 10, 15)]
    intra = ind.pivots(ts, [105.0, 110, 1, 1], [95.0, 90, 1, 1], [99.0, 100, 1, 1])
    assert intra.p == [None, None, 100, 100]
