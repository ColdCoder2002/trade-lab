from collections.abc import Sequence

from backend.analytics.patterns.library import BY_ID
from backend.analytics.patterns.shapes import Bars
from backend.analytics.patterns.stats import (
    Hit,
    Setup,
    after,
    attempt,
    backtest,
    baseline,
    state,
    target_gap,
    trade,
)

Row = tuple[float, float, float, float]


def bars(rows: Sequence[Row]) -> Bars:
    return Bars(
        [r[0] for r in rows], [r[1] for r in rows], [r[2] for r in rows], [r[3] for r in rows]
    )


# A hammer completes on candle 2 (range 100-90); then three candles.
ROWS: list[Row] = [
    (110, 111, 104, 105),
    (105, 106, 98, 99),
    (98, 99, 90, 98.5),  # pattern candle: high 99, low 90
    (100, 104, 99, 103),  # entry at this open: 100
    (103, 108, 102, 107),
    (107, 112, 89, 95),
]
HIT = Hit("hammer", 2, 2, "bull")


BARE = Setup(sl="none", target="none")  # time exit only
ATR5 = [5.0] * 10


def setup(**kw: object) -> Setup:
    return Setup(**kw)  # type: ignore[arg-type]


def test_next_open_entry_and_hold_exit_hand_checked() -> None:
    t = trade(bars(ROWS), HIT, setup(hold=2, sl="none", target="none"))
    assert t is not None
    # In at 100 (next open), out at the close two candles later: 107 -> +7%.
    assert (t.entry_i, t.entry, t.exit_i, t.exit, t.outcome) == (3, 100, 4, 107, "time")
    assert round(t.ret_pct, 2) == 7.0 and round(t.mfe_pct, 2) == 8.0 and round(t.mae_pct, 2) == -1.0
    assert t.stop is None and t.r_multiple is None and t.bars_held == 2


def test_pattern_stop_and_rr_target() -> None:
    # Stop at the pattern low 90 (risk 10), target 2R = 120: the last candle falls to 89 first.
    t = trade(bars(ROWS), HIT, setup(hold=3, sl="pattern"), ATR5)
    assert t is not None and t.outcome == "stop" and t.exit == 90 and round(t.ret_pct, 2) == -10.0
    assert t.r_multiple == -1.0
    # 0.5R target = 105 is reached on the second candle (high 108), at 105.
    t2 = trade(bars(ROWS), HIT, setup(hold=3, sl="pattern", target_value=0.5), ATR5)
    assert t2 is not None and t2.outcome == "target" and t2.exit == 105 and t2.exit_i == 4
    assert t2.r_multiple == 0.5


def test_pattern_atr_stop_buffer_minimum_and_too_wide() -> None:
    # ATR 5: low 90 - 0.1 x 5 = 89.5, more than 0.5 ATR below the entry 100; candle 5 hits it.
    t = trade(bars(ROWS), HIT, setup(hold=3), ATR5)
    assert t is not None and t.stop == 89.5 and t.exit == 89.5 and t.outcome == "stop"
    # ATR 50: 85 would sit inside the 0.5 ATR minimum (75), so the stop moves out to 75.
    wide = trade(bars(ROWS), HIT, setup(hold=3, max_risk_atr=0), [50.0] * 6)
    assert wide is not None and wide.stop == 75
    # ATR 3: risk 10.3 is more than 3 x ATR = 9, so the trade is skipped.
    assert attempt(bars(ROWS), HIT, setup(hold=3), [3.0] * 6) == "too_wide"
    # No ATR yet (warm-up): skipped unless the stop does not need it.
    assert attempt(bars(ROWS), HIT, setup(hold=3)) == "no_atr"
    assert trade(bars(ROWS), HIT, setup(hold=3, sl="pattern")) is not None


def test_atr_and_pct_stops_and_targets() -> None:
    # 1.5 x ATR 4 below 100 = 94; target 2 x ATR = 108, reached on candle 4 (high 108).
    t = trade(bars(ROWS), HIT, setup(hold=3, sl="atr", target="atr"), [4.0] * 6)
    assert t is not None and t.stop == 94 and t.target == 108 and t.exit == 108 and t.exit_i == 4
    # 5% stop = 95, 3% target = 103: candle 3 trades up to 104.
    p = trade(bars(ROWS), HIT, setup(hold=3, sl="pct", sl_value=5, target="pct", target_value=3))
    assert p is not None and p.stop == 95 and p.exit == 103 and p.exit_i == 3


def test_swing_target_same_candle_counts_the_stop() -> None:
    # The highest high of the candles before the pattern is 111; candle 5 reaches 112 but also
    # falls to 89 below the stop 90: both in one candle, so the stop counts (and it is flagged).
    t = trade(bars(ROWS), HIT, setup(hold=3, sl="pattern", target="swing"), ATR5)
    assert t is not None and t.target == 111 and t.outcome == "stop" and t.ambiguous


def test_breakeven_moves_the_stop_to_the_entry() -> None:
    rows = [*ROWS[:5], (107, 111, 106, 110), (110, 110, 99, 101)]
    s = setup(hold=4, sl="pattern", target_value=3, breakeven=True)
    # 1R = 110 is reached on candle 5; candle 6 falls back to the entry 100 and exits there.
    t = trade(bars(rows), HIT, s, ATR5)
    assert t is not None and t.outcome == "breakeven" and t.exit == 100 and t.ret_pct == 0
    off = trade(bars(rows), HIT, setup(hold=4, sl="pattern", target_value=3), ATR5)
    assert off is not None and off.outcome == "time" and off.exit == 101


def test_gap_through_the_stop_before_entry_is_skipped() -> None:
    rows = ROWS[:3] + [(88, 92, 87, 91)] * 3
    assert attempt(bars(rows), HIT, setup(hold=2, sl="pattern"), ATR5) == "no_room"


def test_breakout_entry_and_untriggered() -> None:
    # Pattern high 99: candle 3 trades up to 104, so the entry is at its open 100 (above 99).
    s = setup(hold=1, entry="breakout", sl="none", target="none")
    t = trade(bars(ROWS), HIT, s)
    assert t is not None and t.entry_i == 3 and t.entry == 100
    flat = ROWS[:3] + [(95, 98, 94, 96)] * 4
    assert attempt(bars(flat), HIT, s) == "untriggered"
    assert state(bars(ROWS), HIT) == "triggered" and state(bars(flat), HIT) == "confirmed"


def test_bearish_returns_count_a_fall_as_a_win_and_baseline() -> None:
    rows: list[Row] = [(100, 101, 99, 100), (100, 102, 95, 96), (96, 97, 90, 91)]
    t = trade(bars(rows), Hit("x", 0, 0, "bear"), setup(hold=2, sl="none", target="none"))
    assert t is not None and round(t.ret_pct, 2) == 9.0  # 100 -> 91 short
    # bearish: stop at the pattern high 101, 2R target 98 below; candle 1 (102 / 95) touches
    # both, so the stop counts
    s = trade(bars(rows), Hit("x", 0, 0, "bear"), setup(hold=2, sl="pattern"), [1.0] * 3)
    assert s is not None and (s.stop, s.target, s.exit, s.outcome) == (101, 98, 101, "stop")
    assert s.ambiguous and s.r_multiple == -1.0
    assert attempt(bars(rows), Hit("x", 0, 0, "neutral"), BARE) == "neutral"
    assert round(baseline(bars(rows), 1), 2) == round(((96 - 100) / 100 + (91 - 96) / 96) * 50, 2)


def test_backtest_counts_every_appearance() -> None:
    fall: list[Row] = [(160 - 6 * k, 161 - 6 * k, 153 - 6 * k, 154 - 6 * k) for k in range(8)]
    res = backtest(bars(fall + ROWS), setup(hold=2, sl="none", target="none"), (BY_ID["hammer"],))
    s = res.stats["hammer"]
    assert [h.end for h in res.hits] == [10] and s.seen == 1 and len(s.trades) == 1
    assert res.trades[("hammer", 10)].exit == 107
    summ = s.summary(baseline=1.0)
    assert summ["win_rate"] == 100.0 and summ["avg_ret"] == 7.0 and summ["edge"] == 6.0
    assert summ["time_exits"] == 1 and summ["avg_bars"] == 2.0
    # default stop needs ATR(14), not ready 11 candles in: counted, not traded, reason kept
    warm = backtest(bars(fall + ROWS), setup(hold=2), (BY_ID["hammer"],))
    assert not warm.stats["hammer"].trades and warm.skips[("hammer", 10)] == "no_atr"


def test_no_time_limit_runs_to_stop_or_target_else_open() -> None:
    # The Lab rule: 8% stop (92), swing target = highest high before the pattern (111).
    lab = setup(hold=0, sl="pct", sl_value=8, target="swing", max_risk_atr=0)
    t = trade(bars(ROWS), HIT, lab)
    # candle 5 reaches 112 (target 111) and falls to 89 (stop 92): both, so the stop counts
    assert t is not None and t.stop == 92 and t.target == 111 and t.outcome == "stop"
    calm = [*ROWS[:5], (107, 109, 105, 108)]
    o = trade(bars(calm), HIT, lab)
    assert o is not None and o.outcome == "open" and o.exit == 108 and o.exit_i == 5


def test_swing_target_below_the_entry_is_not_taken_and_after_move() -> None:
    lab = setup(hold=0, sl="pct", sl_value=8, target="swing", max_risk_atr=0)
    low_before = [(90, 95, 88, 92), (92, 96, 89, 94), (98, 99, 90, 98.5), (100, 104, 99, 103)]
    assert attempt(bars(low_before), HIT, lab) == "no_target"  # 96 is below the entry 100
    up = after(bars(ROWS), HIT, 2)  # close 98.5 -> 107 two candles later
    assert up is not None and round(up, 4) == round((107 - 98.5) / 98.5 * 100, 4)
    assert after(bars(ROWS[:3]), HIT) is None


def test_target_too_close_is_skipped_with_its_distance() -> None:
    # Swing target 111 from the entry 100 is 11% away: kept at a 5% minimum, skipped at 15%.
    near = setup(hold=0, sl="pct", sl_value=8, target="swing", max_risk_atr=0, min_target_pct=15)
    assert attempt(bars(ROWS), HIT, near, ATR5) == "too_close"
    assert target_gap(bars(ROWS), HIT, near, ATR5) == 11.0
    ok = setup(hold=0, sl="pct", sl_value=8, target="swing", max_risk_atr=0, min_target_pct=5)
    assert not isinstance(attempt(bars(ROWS), HIT, ok, ATR5), str)


def test_the_lab_rule_lives_in_one_place() -> None:
    from backend.analytics.patterns import rules

    assert rules.RULE.min_target_pct == rules.MIN_TARGET_PCT == 5
    assert rules.RULE.sl_value == rules.STOP_PCT == 8
    assert "less than 5% away" in rules.RULE_TEXT and "Stop-loss 8% away" in rules.RULE_TEXT
