from decimal import Decimal

from backend.fno.levels.daytype import classify

OR = (2610000, 2600000)  # 100-point opening range
WIDE_PREV = 30000  # previous day range 300 points -> the OR is narrow (<= 150)


def test_forming_until_opening_range_done() -> None:
    assert classify(None, [], WIDE_PREV, False, None).kind == "FORMING"
    assert classify(OR, [], WIDE_PREV, False, None).kind == "FORMING"


def test_trend_up_with_narrow_opening_range() -> None:
    d = classify(OR, [2605000, 2611000, 2612000], WIDE_PREV, False, None)
    assert d.kind == "TREND_UP"
    assert "Narrow opening range" in d.reasons


def test_trend_down_with_narrow_cpr() -> None:
    d = classify(OR, [2599000, 2598000], 15000, True, None)
    assert d.kind == "TREND_DOWN"
    assert d.reasons[-1] == "Narrow CPR"


def test_vix_jump_supports_a_trend() -> None:
    d = classify(OR, [2599000, 2598000], 15000, False, Decimal("6.2"))
    assert d.kind == "TREND_DOWN"
    assert "India VIX up 6.2%" in d.reasons


def test_weak_breakout_is_range() -> None:
    d = classify(OR, [2611000, 2612000], 15000, False, Decimal(1))
    assert d.kind == "RANGE"
    assert d.reasons[-1].startswith("Weak breakout")


def test_one_close_outside_is_not_enough() -> None:
    d = classify(OR, [2605000, 2611000], WIDE_PREV, True, None)
    assert d.kind == "RANGE"
    assert d.reasons == ("Needs 2 closes in a row outside the opening range",)
    assert classify(OR, [2605000], WIDE_PREV, True, None).reasons == ("Inside the opening range",)


def test_both_sides_crossed_is_range() -> None:
    d = classify(OR, [2611000, 2599000, 2605000], WIDE_PREV, True, None)
    assert d.kind == "RANGE"
    assert d.reasons == ("Closed on both sides of the opening range",)
