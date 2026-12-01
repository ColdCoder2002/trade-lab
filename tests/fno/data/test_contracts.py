from datetime import date
from decimal import Decimal

from backend.fno.data import contracts as cx
from tests.fno.helpers import chain, master_row

TUE = date(2026, 12, 8)
NEXT = date(2026, 12, 15)


def test_parses_futures_and_options_from_master() -> None:
    rows = [
        master_row("1", "FUT", date(2026, 12, 29), lot=65),
        master_row("2", "CE", TUE, 26000),
        master_row("3", "PE", TUE, 26050),
        {**master_row("4", "CE", TUE, 26000), "name": "BANKNIFTY"},
        {**master_row("5", "CE", TUE, 26000), "exch_seg": "BFO"},
        {**master_row("6", "FUT", TUE), "instrumenttype": "FUTSTK"},
    ]
    got = cx.from_master(rows, {"NIFTY"})
    assert [c.token for c in got] == ["1", "2", "3"]
    fut, ce, pe = got
    assert fut.kind == "FUT" and fut.strike is None and fut.lot_size == 65
    assert fut.expiry == date(2026, 12, 29) and fut.tick == Decimal("0.05")
    assert ce.kind == "CE" and ce.strike == Decimal("26000.00")
    assert pe.kind == "PE" and pe.strike == Decimal("26050.00")


def test_lot_size_comes_from_the_master() -> None:
    (c,) = cx.from_master([master_row("1", "FUT", TUE, lot=75)], {"NIFTY"})
    assert c.lot_size == 75


def test_strike_step_is_the_common_gap() -> None:
    strikes = [Decimal(x) for x in (25900, 25950, 26000, 26050, 26100, 26500)]
    assert cx.strike_step(strikes) == Decimal(50)
    assert cx.strike_step([Decimal(1)]) is None


def test_records_nearest_expiry_and_next_on_expiry_day() -> None:
    cs = cx.from_master(
        chain(TUE, range(26000, 26100, 50), 10) + chain(NEXT, range(26000, 26100, 50), 50),
        {"NIFTY"},
    )
    assert cx.option_expiries_to_record(cs, date(2026, 12, 7)) == [TUE]
    assert cx.option_expiries_to_record(cs, TUE) == [TUE, NEXT]
    assert cx.option_expiries_to_record(cs, date(2026, 12, 9)) == [NEXT]
    assert cx.option_expiries_to_record([], TUE) == []


def test_options_around_atm() -> None:
    cs = cx.from_master(chain(TUE, range(25000, 27050, 50), 10), {"NIFTY"})
    got = cx.options_around(cs, TUE, Decimal("26012.4"), 10)
    strikes = sorted({c.strike for c in got if c.strike is not None})
    assert len(got) == 42  # 21 strikes x CE + PE
    assert strikes[0] == Decimal(25500) and strikes[-1] == Decimal(26500)
    # near the edge of the listed chain: fewer strikes, never an error
    edge = cx.options_around(cs, TUE, Decimal(25010), 10)
    assert min(c.strike or 0 for c in edge) == Decimal(25000) and len(edge) == 22
