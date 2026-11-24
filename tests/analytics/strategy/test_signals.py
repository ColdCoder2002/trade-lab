"""Rule evaluation checked by hand."""

from datetime import UTC, datetime

from backend.analytics.strategy import signals
from backend.analytics.strategy.library import above, any_, cross_down, cross_up, ind, num, px
from tests.helpers import closes_data, entry_cmp, make_strategy

CLOSES = [1.0, 2, 3, 2, 1, 2, 3]
# SMA 3:    -, -, 2, 2.33, 2, 1.67, 2


def test_crosses_by_hand() -> None:
    sma3 = ind("sma", period=3)
    sig = signals.evaluate(
        make_strategy(cross_up(px(), sma3), cross_down(px(), sma3)), closes_data(CLOSES)
    )
    assert sig.entry == [False, False, False, False, False, True, False]
    assert sig.exit == [False, False, False, True, False, False, False]


def test_shift_and_factor() -> None:
    rising = make_strategy(above(px(), px(shift=1)))
    assert signals.Evaluator(closes_data(CLOSES)).operand(entry_cmp(rising).right) == [
        None,
        1,
        2,
        3,
        2,
        1,
        2,
    ]
    want = [False, True, True, False, False, True, True]
    assert signals.evaluate(rising, closes_data(CLOSES)).entry == want
    # 2 > 1.4, 3 > 2.8, 2 > 4.2 no, 1 > 2.8 no, 2 > 1.4, 3 > 2.8
    scaled = make_strategy(above(px(), px(shift=1, factor=1.4)))
    assert signals.evaluate(scaled, closes_data(CLOSES)).entry == want


def test_not_is_false_during_warm_up() -> None:
    s = make_strategy({"not": above(px(), ind("sma", period=3))})
    assert signals.evaluate(s, closes_data(CLOSES)).entry == [
        False,
        False,
        False,
        True,
        True,
        False,
        False,
    ]


def test_all_any_with_unknown_values() -> None:
    assert signals._all((True, None)) is None
    assert signals._all((False, None)) is False
    assert signals._any((True, None)) is True
    assert signals._any((False, None)) is None
    s = make_strategy(any_(above(px(), num(2.5)), above(ind("sma", period=3), num(100))))
    assert signals.evaluate(s, closes_data(CLOSES)).entry == [
        False,
        False,
        True,
        False,
        False,
        False,
        True,
    ]


def test_time_operand_is_ist_hhmm() -> None:
    t0 = int(datetime(2026, 1, 5, 3, 45, tzinfo=UTC).timestamp())  # 09:15 IST
    ts = [t0, t0 + 900, t0 + 5 * 3600 + 900]  # 09:15, 09:30, 14:30
    s = make_strategy(above(px("time"), num(929)), timeframes=["15m"])
    assert signals.evaluate(s, closes_data([1.0, 1, 1], ts)).entry == [False, True, True]
    ev = signals.Evaluator(closes_data([1.0] * 3, ts))
    assert ev.operand(entry_cmp(s).left) == [915, 930, 1430]


def test_indicator_results_are_cached() -> None:
    ev = signals.Evaluator(closes_data(CLOSES))
    s = make_strategy(cross_up(px(), ind("sma", period=3)), cross_down(px(), ind("sma", period=3)))
    ev.rule(s.entry)
    ev.rule(s.exit)
    assert len(ev._cache) == 1
