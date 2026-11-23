import pytest

from backend import weights


def test_known_and_approx_weights_sum_to_100() -> None:
    members = ["HDFCBANK", "RELIANCE", "AAA", "BBB"]
    out = weights.live_weights("NIFTY50", members, {}, {})
    assert sum(w.weight for w in out) == pytest.approx(100)
    by = {w.symbol: w for w in out}
    assert not by["HDFCBANK"].approx and by["AAA"].approx
    assert by["AAA"].weight == pytest.approx(by["BBB"].weight)
    assert by["HDFCBANK"].weight > by["RELIANCE"].weight


def test_price_drift_moves_weight() -> None:
    members = ["HDFCBANK", "ICICIBANK"]
    flat = weights.live_weights("NIFTY50", members, {}, {})
    doubled = weights.live_weights("NIFTY50", members, {"ICICIBANK": 200.0}, {"ICICIBANK": 100.0})
    assert doubled[1].weight > flat[1].weight


def test_unknown_index_is_equal_weight() -> None:
    out = weights.live_weights("NIFTYIT", ["A", "B", "C", "D"], {}, {})
    assert {round(w.weight, 6) for w in out} == {25.0}
    assert all(w.approx for w in out)
