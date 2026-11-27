from collections.abc import Sequence

from backend.analytics.patterns.library import BY_ID
from backend.analytics.patterns.shapes import Bars
from backend.analytics.patterns.stats import Hit, Setup, backtest, baseline, state, trade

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


def test_next_open_entry_and_hold_exit_hand_checked() -> None:
    t = trade(bars(ROWS), HIT, Setup(hold=2))
    assert t is not None
    # In at 100 (next open), out at the close two candles later: 107 -> +7%.
    assert (t.entry_i, t.entry, t.exit_i, t.exit, t.outcome) == (3, 100, 4, 107, "time")
    assert round(t.ret_pct, 2) == 7.0 and round(t.mfe_pct, 2) == 8.0 and round(t.mae_pct, 2) == -1.0


def test_stop_and_target() -> None:
    # Stop at the pattern low 90 (risk 10), target 2R = 120: the last candle falls to 89 first.
    t = trade(bars(ROWS), HIT, Setup(hold=3, exit="stop_target"))
    assert t is not None and t.outcome == "stop" and t.exit == 90 and round(t.ret_pct, 2) == -10.0
    # 0.5R target = 105 is reached on the second candle (high 108), at 105.
    t2 = trade(bars(ROWS), HIT, Setup(hold=3, exit="stop_target", rr=0.5))
    assert t2 is not None and t2.outcome == "target" and t2.exit == 105 and t2.exit_i == 4


def test_breakout_entry_and_untriggered() -> None:
    # Pattern high 99: candle 3 trades up to 104, so the entry is at its open 100 (above 99).
    t = trade(bars(ROWS), HIT, Setup(hold=1, entry="breakout"))
    assert t is not None and t.entry_i == 3 and t.entry == 100
    flat = ROWS[:3] + [(95, 98, 94, 96)] * 4
    assert trade(bars(flat), HIT, Setup(hold=1, entry="breakout")) is None
    assert state(bars(ROWS), HIT) == "triggered" and state(bars(flat), HIT) == "confirmed"


def test_bearish_returns_count_a_fall_as_a_win_and_baseline() -> None:
    rows: list[Row] = [(100, 101, 99, 100), (100, 102, 95, 96), (96, 97, 90, 91)]
    t = trade(bars(rows), Hit("x", 0, 0, "bear"), Setup(hold=2))
    assert t is not None and round(t.ret_pct, 2) == 9.0  # 100 -> 91 short
    assert trade(bars(rows), Hit("x", 0, 0, "neutral"), Setup()) is None
    assert round(baseline(bars(rows), 1), 2) == round(((96 - 100) / 100 + (91 - 96) / 96) * 50, 2)


def test_backtest_counts_every_appearance() -> None:
    fall: list[Row] = [(160 - 6 * k, 161 - 6 * k, 153 - 6 * k, 154 - 6 * k) for k in range(8)]
    hits, stats = backtest(bars(fall + ROWS), Setup(hold=2), (BY_ID["hammer"],))
    s = stats["hammer"]
    assert [h.end for h in hits] == [10] and s.seen == 1 and len(s.trades) == 1
    summ = s.summary(baseline=1.0)
    assert summ["win_rate"] == 100.0 and summ["avg_ret"] == 7.0 and summ["edge"] == 6.0
