"""Stop / target fills inside one candle, by hand. Long: stop 95, target 105 unless noted."""

from decimal import Decimal

from backend.analytics.backtest.fills import Fill, check, slipped
from backend.analytics.backtest.types import Candle

D = Decimal


def bar(o: float, h: float, lo: float, c: float = 100) -> Candle:
    return Candle(0, D(str(o)), D(str(h)), D(str(lo)), D(str(c)))


def go(
    b: Candle, stop: float = 95, target: float = 105, side: str = "long", **kw: object
) -> Fill | None:
    args: dict[str, object] = {"accuracy": "realistic", "same_bar": "path", "slip": D(0)} | kw
    return check(b, side, D(str(stop)), D(str(target)), **args)  # type: ignore[arg-type]


def test_nothing_hit() -> None:
    assert go(bar(100, 104, 96)) is None


def test_plain_hits() -> None:
    assert go(bar(100, 101, 94)) == Fill(D(95), "stop")
    assert go(bar(100, 106, 99)) == Fill(D(105), "target")


def test_gap_fills_at_open() -> None:
    assert go(bar(93, 96, 92)) == Fill(D(93), "stop", gap=True)
    assert go(bar(107, 108, 104)) == Fill(D(107), "target", gap=True)
    # slippage 0.1% on the stop: 93 x 0.999 = 92.907 -> 92.91; none on the target
    assert go(bar(93, 96, 92), slip=D("0.001")) == Fill(D("92.91"), "stop", gap=True)
    assert go(bar(107, 108, 104), slip=D("0.001")) == Fill(D(107), "target", gap=True)


def test_entry_bar_has_no_gap() -> None:
    assert go(bar(93, 96, 92), entered_at_open=True) == Fill(D(95), "stop")


def test_both_hit_path_rule() -> None:
    # open 100, high 104, low 94: high is nearer (4 < 6) -> high first -> target 103
    assert go(bar(100, 104, 94), target=103) == Fill(D(103), "target", True, D(95))
    # tie (6 = 6) -> stop first
    assert go(bar(100, 106, 94)) == Fill(D(95), "stop", True, D(105))
    # conservative and fast always take the stop
    assert go(bar(100, 104, 94), target=103, same_bar="conservative") == Fill(
        D(95), "stop", True, D(103)
    )
    assert go(bar(100, 104, 94), target=103, accuracy="fast") == Fill(D(95), "stop", True, D(103))


def test_precise_uses_finer_candles() -> None:
    finer = [bar(100, 100.5, 94.5), bar(95, 104, 95)]
    got = go(bar(100, 104, 94), target=103, accuracy="precise", finer=finer)
    assert got == Fill(D(95), "stop", by_intrabar=True)  # the path rule would have said target


def test_fast_ignores_gaps() -> None:
    assert go(bar(93, 96, 92), accuracy="fast") == Fill(D(95), "stop")


def test_short_mirror() -> None:
    # short: stop 105 above, target 95 below
    got = go(bar(106, 107, 104), stop=105, target=95, side="short")
    assert got == Fill(D(106), "stop", gap=True)
    assert go(bar(100, 101, 94), stop=105, target=95, side="short") == Fill(D(95), "target")
    # open nearer the high -> high first -> the short's stop
    got = go(bar(100, 104, 94), stop=103.5, target=95, side="short")
    assert got == Fill(D("103.5"), "stop", True, D(95))


def test_slipped_directions() -> None:
    s = D("0.01")
    assert slipped(D(100), "long", s, closing=False) == D(101)  # buy higher
    assert slipped(D(100), "long", s, closing=True) == D(99)  # sell lower
    assert slipped(D(100), "short", s, closing=False) == D(99)
    assert slipped(D(100), "short", s, closing=True) == D(101)
