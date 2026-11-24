import math

from backend.analytics.scoring.score import (
    Hit,
    Proven,
    evidence,
    families,
    fresh_age,
    freshness,
    proven_weight,
    score,
)

GOOD = Proven(12, 65, 2.0, 60, 20)
BAD = Proven(12, 30, 0.4, -30, 20)
ALL = ["trend", "momentum", "mean_reversion", "breakout", "volume"]


def test_fresh_age_counts_only_the_start_of_a_signal() -> None:
    assert fresh_age([False, False, True]) == 0
    assert fresh_age([False, True, True, True]) == 2  # started 2 candles ago, still on
    assert fresh_age([True] * 10) is None  # on for a long time: not fresh
    assert fresh_age([False, True, False, False, False, False, False]) is None  # too old
    assert fresh_age([True]) == 0
    assert fresh_age([]) is None


def test_weights() -> None:
    assert [freshness(a) for a in range(5)] == [1.0, 0.8, 0.6, 0.4, 0.2]
    assert proven_weight(None) == 0.3
    assert proven_weight(Proven(3, 100, None, 50, 10)) == 0.3  # too few trades
    assert proven_weight(GOOD) == 1.0
    assert proven_weight(Proven(10, 60, 1.0, 5, 10)) == 0.5
    assert proven_weight(BAD) == 0.2
    assert proven_weight(Proven(10, 20, 0.05, -60, 10)) == 0.05
    assert proven_weight(Proven(10, 90, None, 80, 10)) == 1.0  # no losing trade


def test_score_is_net_and_saturates_slowly() -> None:
    assert score([]) == 0
    one = score([Hit("a", "trend", 0, GOOD)])
    assert one == round(100 * (1 - math.exp(-1 / 4)) * (0.5 + 0.5 * 1 / 5))
    five = [Hit(f"s{i}", fam, 0, GOOD) for i, fam in enumerate(ALL)]
    assert families(five) == 5 and evidence(five) == 5
    assert 70 <= score(five) < 100  # strong agreement, still not the ceiling
    many = five * 4
    assert score(many) > score(five) and score(many) <= 100
    assert score([Hit("a", "trend", 4, GOOD)]) < one  # older
    assert score([Hit("a", "trend", 0, BAD)]) < one  # weak record
    # sell signals on the same stock cancel buy evidence
    assert score(five, against=five) < score(five)
    assert score([Hit("a", "trend", 0, GOOD)], against=five) == 0
    # a family needs a real signal to count
    assert families([Hit("a", "trend", 4, BAD)]) == 0
