import pytest

from backend.analytics.patterns.library import BY_ID, PATTERNS
from tests.analytics.patterns.helpers import with_trend

# Rules that do not ask for a prior trend (the shape alone is the signal).
NO_TREND = {
    "dragonfly_doji",
    "gravestone_doji",
    "bullish_kicker",
    "bearish_kicker",
    "three_white_soldiers",
    "three_black_crows",
    "identical_three_crows",
}


def test_about_seventy_unique_patterns_with_meaning_and_shape() -> None:
    assert len(PATTERNS) >= 60 and len(BY_ID) == len(PATTERNS)
    for p in PATTERNS:
        assert p.bars == len(p.shape) and 1 <= p.bars <= 5 and p.about
        for o, h, lo, c in p.shape:
            assert lo <= min(o, c) <= max(o, c) <= h


@pytest.mark.parametrize("p", PATTERNS, ids=lambda p: p.id)
def test_each_textbook_shape_is_found_by_its_rule(p) -> None:  # type: ignore[no-untyped-def]
    b = with_trend(p)
    assert p.detect(b, len(b) - 1)


@pytest.mark.parametrize(
    "p", [p for p in PATTERNS if p.kind == "reversal" and p.id not in NO_TREND], ids=lambda p: p.id
)
def test_reversals_need_the_trend_they_reverse(p) -> None:  # type: ignore[no-untyped-def]
    wrong = "up" if p.side == "bull" else "down"
    b = with_trend(p, wrong)
    assert not p.detect(b, len(b) - 1)


def test_out_of_range_is_never_a_pattern() -> None:
    p = BY_ID["morning_star"]
    b = with_trend(p)
    assert not p.detect(b, 1) and not p.detect(b, len(b))
