"""The first five strategies on hand-made 5-minute candles: each fires on its setup only, at most
once a day, inside 09:30-14:30, risks 10-60 points and aims for 2R."""

from collections.abc import Mapping
from datetime import date
from decimal import Decimal

from backend.fno.backtest.strategy import Candle, Context
from backend.fno.strategies import ALL
from backend.fno.strategies.first5 import orb, pdh_retest, rejection, sweep, vwap_pullback
from tests.fno.sim.helpers import at

D = Decimal
DAY = date(2026, 1, 5)


def c(i: int, o: float, h: float, lo: float, cl: float) -> Candle:
    return Candle(at(DAY, 9, 15) + 300 * i, D(str(o)), D(str(h)), D(str(lo)), D(str(cl)))


def flat(n: int, p: float = 26000) -> list[Candle]:
    return [c(i, p, p + 5, p - 5, p) for i in range(n)]


def ctx(today: list[Candle], levels: Mapping[str, tuple[Decimal, ...]], trades: int = 0) -> Context:
    return Context(
        day=DAY,
        now=today[-1].ts + 300,
        today=tuple(today),
        history=(),
        levels=levels,
        trades_today=trades,
    )


def test_registry() -> None:
    assert [s.key for s in ALL] == ["orb", "pdh_retest", "rejection", "sweep", "vwap_pullback"]


def test_orb_first_close_outside_only() -> None:
    lv = {"ORH": (D(26010),), "ORL": (D(25970),)}
    today = [*flat(5), c(5, 26005, 26025, 26004, 26020)]
    sig = orb(ctx(today, lv))
    assert sig is not None and sig.side == "CE" and sig.stop == D(25990)
    assert sig.target == D(26020) + 2 * D(30)
    again = [*today, c(6, 26020, 26030, 26015, 26025)]
    assert orb(ctx(again, lv)) is None  # not the first close above any more
    assert orb(ctx(today, lv, trades=1)) is None  # one trade a day
    wide = {"ORH": (D(26010),), "ORL": (D(25800),)}
    assert orb(ctx(today, wide)) is None  # risk over 60 points
    down = [*flat(5), c(5, 25975, 25976, 25950, 25955)]
    sig = orb(ctx(down, lv))
    assert sig is not None and sig.side == "PE" and sig.stop == D(25990)


def test_pdh_retest() -> None:
    lv = {"PDH": (D(26000),)}
    today = [*flat(4, 25990), c(4, 25995, 26040, 25995, 26035), c(5, 26010, 26032, 26003, 26025)]
    sig = pdh_retest(ctx(today, lv))
    assert sig is not None and sig.side == "CE" and sig.stop == D(25995)
    no_break = [*flat(5, 25990), c(5, 25995, 26020, 25996, 26010)]
    assert pdh_retest(ctx(no_break, lv)) is None


def test_rejection_wick() -> None:
    lv = {"S1": (D(25950),)}
    hammer = [*flat(6), c(6, 25985, 25990, 25948, 25988)]
    sig = rejection(ctx(hammer, lv))
    assert sig is not None and sig.side == "CE" and sig.stop == D(25943)
    assert "S1" in sig.reason
    far = {"S1": (D(25900),)}
    assert rejection(ctx(hammer, far)) is None  # wick did not reach a level
    star = [*flat(6), c(6, 26015, 26052, 26010, 26012)]
    sig = rejection(ctx(star, {"R1": (D(26050),)}))
    assert sig is not None and sig.side == "PE" and sig.stop == D(26057)


def test_sweep() -> None:
    lv = {"PDL": (D(25960),)}
    today = [*flat(6), c(6, 25975, 25980, 25950, 25970)]
    sig = sweep(ctx(today, lv))
    assert sig is not None and sig.side == "CE" and sig.stop == D(25945)
    shallow = [*flat(6), c(6, 25975, 25980, 25959, 25970)]
    assert sweep(ctx(shallow, lv)) is None  # under 3 points through
    held = [*flat(6), c(6, 25975, 25980, 25950, 25955)]
    assert sweep(ctx(held, lv)) is None  # closed below: a real break


def test_vwap_pullback() -> None:
    lv = {"VWAP": (D(26000),)}
    up = [c(i, 26020, 26030, 26015, 26025) for i in range(12)]
    today = [*up, c(12, 26015, 26022, 26002, 26020)]
    sig = vwap_pullback(ctx(today, lv))
    assert sig is not None and sig.side == "CE" and sig.stop == D(25995)
    mixed = [*up[:-2], c(10, 25995, 26000, 25990, 25995), c(11, 26020, 26030, 26015, 26025)]
    assert vwap_pullback(ctx([*mixed, today[-1]], lv)) is None
    assert vwap_pullback(ctx(today, {})) is None  # no VWAP (no futures volume that day)


def test_time_window() -> None:
    lv = {"PDL": (D(25960),)}
    early = [*flat(2), c(2, 25975, 25980, 25950, 25970)]  # decides at 09:30
    assert sweep(ctx(early, lv)) is not None
    too_early = [*flat(1), c(1, 25975, 25980, 25950, 25970)]  # 09:25
    assert sweep(ctx(too_early, lv)) is None
    late = [*flat(64), c(64, 25975, 25980, 25950, 25970)]  # 14:40
    assert sweep(ctx(late, lv)) is None
