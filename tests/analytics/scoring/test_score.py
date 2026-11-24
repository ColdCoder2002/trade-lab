from backend.analytics.scoring.score import Hit, Proven, fresh_age, freshness, proven_weight, score


def test_fresh_age_counts_only_the_start_of_a_signal() -> None:
    assert fresh_age([False, False, True]) == 0
    assert fresh_age([False, True, True, True]) == 2  # started 2 candles ago, still on
    assert fresh_age([True] * 10) is None  # on for a long time: not fresh
    assert fresh_age([False, True, False, False, False, False, False]) is None  # too old
    assert fresh_age([True]) == 0  # very first candle
    assert fresh_age([]) is None


def test_weights() -> None:
    assert [freshness(a) for a in range(5)] == [1.0, 0.8, 0.6, 0.4, 0.2]
    assert proven_weight(None) == 0.5
    assert proven_weight(Proven(3, 100, None, 50, 10)) == 0.5  # too few trades
    assert proven_weight(Proven(10, 60, 2.0, 40, 10)) == 1.0
    assert proven_weight(Proven(10, 60, 1.0, 5, 10)) == 0.5
    assert proven_weight(Proven(10, 30, 0.5, -20, 10)) == 0.25
    assert proven_weight(Proven(10, 55, 1.4, -1, 10)) == 0.3  # lost money overall
    assert proven_weight(Proven(10, 90, None, 80, 10)) == 1.0  # no losing trade


def test_score_rewards_agreement_freshness_and_record() -> None:
    good = Proven(12, 65, 2.0, 60, 20)
    assert score([]) == 0
    one = score([Hit("a", "trend", 0, good)])
    assert one == round(100 * (0.6 * 0.2 + 0.4 * (1 / 3)))
    many = score(
        [
            Hit(f"s{i}", fam, 0, good)
            for i, fam in enumerate(["trend", "momentum", "mean_reversion", "breakout", "volume"])
        ]
    )
    assert many == 100
    old = score([Hit("a", "trend", 4, good)])
    assert old < one
    weak = score([Hit("a", "trend", 0, Proven(12, 30, 0.4, -30, 20))])
    assert weak < one
