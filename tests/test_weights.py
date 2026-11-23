import pytest

from backend.services import weights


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


def test_nifty50_snapshot_is_complete() -> None:
    snap = weights.SNAPSHOTS["NIFTY50"]
    assert len(snap.weights) == 50
    assert sum(snap.weights.values()) == pytest.approx(100, abs=0.1)


def test_snapshot_matches_index_members() -> None:
    import csv
    from pathlib import Path

    path = Path("data/indices/ind_nifty50list.csv")
    with path.open(encoding="utf-8-sig") as f:
        members = {r["Symbol"].strip() for r in csv.DictReader(f)}
    assert set(weights.SNAPSHOTS["NIFTY50"].weights) == members
