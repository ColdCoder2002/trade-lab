"""Built-in strategies."""

from backend.analytics.strategy import library, signals
from tests.helpers import entry_cmp, intraday, synthetic


def test_library_size_and_ids() -> None:
    items = library.defaults()
    assert 50 <= len(items) <= 60
    ids = [s.id for s in items]
    assert len(set(ids)) == len(ids)
    assert len({s.name for s in items}) == len(items)
    assert library.by_id("sma-50-200-cross") is not None
    assert library.by_id("missing") is None
    assert {s.category for s in items} >= {"trend", "momentum", "mean_reversion", "breakout"}


def test_every_default_strategy_fires_on_sample_data() -> None:
    daily = synthetic(86400, 1500, 1_600_000_000, 1)
    intra = intraday(60)
    for s in library.defaults():
        d = intra if s.timeframes[0] in ("15m", "1h") else daily
        sig = signals.evaluate(s, d)
        assert any(sig.entry), s.id
        assert any(sig.exit), s.id


def test_golden_cross_matches_manual_check() -> None:
    d = synthetic(86400, 1500, 1_600_000_000, 3)
    strategy = library.by_id("sma-50-200-cross")
    assert strategy is not None
    ev = signals.Evaluator(d)
    fast, slow = ev.operand(entry_cmp(strategy).left), ev.operand(entry_cmp(strategy).right)
    manual = []
    for i in range(len(d)):
        f0, s0 = (fast[i - 1], slow[i - 1]) if i else (None, None)
        f1, s1 = fast[i], slow[i]
        ok = None not in (f0, s0, f1, s1)
        manual.append(ok and f0 <= s0 and f1 > s1)  # type: ignore[operator]
    sig = signals.evaluate(strategy, d)
    assert sig.entry == manual
    assert 1 <= sum(sig.entry) <= 20


def test_every_default_explains_how_it_works() -> None:
    from backend.analytics.strategy.details import DETAILS

    ids = {s.id for s in library.defaults()}
    assert set(DETAILS) == ids
    for s in library.defaults():
        lines = s.details.split("\n")
        assert len(lines) == 4, s.id
        assert lines[0].startswith("Idea:"), s.id
