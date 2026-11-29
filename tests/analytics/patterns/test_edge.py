"""Which bullish patterns made money on a stock: conditions, ranking, random-entry baseline."""

from backend.analytics.patterns import edge
from backend.analytics.patterns.edge import _fails, edges
from backend.services.pattern_edges import bars_of, dumps, loads
from tests.api.test_patterns import history


def test_conditions_each_fail_for_its_own_reason() -> None:
    ok = _fails(n=10, avg=2.0, pf=2.0, beats=1.0, rn=3, ravg=1.0)
    assert ok == ()
    assert _fails(7, 2.0, 2.0, 1.0, 3, 1.0) == (edge.FEW_TRADES,)
    assert _fails(10, -0.1, 0.9, 1.0, 3, 1.0) == (edge.LOSING, edge.LOW_PF)
    assert _fails(10, 1.0, 1.4, 1.0, 3, 1.0) == (edge.LOW_PF,)
    # makes money, but the same rule after any day makes as much: no edge from the pattern
    assert _fails(10, 1.0, 2.0, 0.0, 3, 1.0) == (edge.NOT_BETTER,)
    # worked long ago, not in the last 5 years (or too few trades there)
    assert _fails(10, 1.0, 2.0, 1.0, 3, -0.5) == (edge.RECENT_WEAK,)
    assert _fails(10, 1.0, 2.0, 1.0, 1, 5.0) == (edge.RECENT_WEAK,)
    assert _fails(10, 1.0, None, None, 3, 1.0) == ()  # no losses / no baseline yet: no fail


def test_edges_on_a_zig_zag_rank_the_hammer_and_beat_random_entry() -> None:
    rows = history(400)  # falls, a hammer, a rise: every 12 candles
    e = edges(bars_of(rows), [b.ts for b in rows])
    assert e.baseline is not None and e.baseline_trades > 100
    by = {x.pattern: x for x in e.edges}
    h = by["hammer"]
    assert h.qualified and h.rank in (1, 2) and h.trades >= 30 and h.win_rate == 100.0
    assert h.beats is not None and h.beats > 0 and h.avg > e.baseline
    assert [x.rank for x in e.top] == list(range(1, len(e.top) + 1)) and len(e.top) <= edge.TOP_N
    assert all(x.qualified for x in e.top)
    # stored and read back the same
    back = loads(dumps(e))
    assert back is not None and back.edges == e.edges and back.baseline == e.baseline


def test_rows_of_an_older_version_are_ignored() -> None:
    assert loads('{"v": 0, "base": null, "base_n": 0, "rows": []}') is None
