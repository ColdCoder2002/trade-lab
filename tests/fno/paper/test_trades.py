from decimal import Decimal

from backend.analytics.backtest.charges import Charges
from backend.fno.paper.trades import TradeFill, round_trips

D = Decimal


def fill(
    ts: int, side: str, qty: int, price: str, role: str = "ENTRY", fee: str = "10"
) -> TradeFill:
    return TradeFill(ts, side, role, qty, D(price), Charges(brokerage=D(fee)), ts)


def test_two_trips_in_one_day() -> None:
    trips = round_trips(
        [
            fill(1, "buy", 65, "194.15"),
            fill(2, "sell", 65, "250.05", "EXIT"),
            fill(3, "buy", 65, "198.00"),
            fill(4, "sell", 65, "185.70", "STOP"),
        ]
    )
    assert len(trips) == 2
    a, b = trips
    assert (a.direction, a.closed, a.avg_entry, a.avg_exit, a.closed_by) == (
        "long",
        True,
        D("194.15"),
        D("250.05"),
        "EXIT",
    )
    assert a.gross == D("3633.50") and a.charges.total == D(20)
    assert (a.opened_ts, a.closed_ts) == (1, 2)
    assert b.gross == D("-799.50") and b.closed_by == "STOP"


def test_scale_in_and_partial_exit_stays_open() -> None:
    (t,) = round_trips(
        [fill(1, "buy", 65, "100"), fill(2, "buy", 65, "110"), fill(3, "sell", 65, "120", "TARGET")]
    )
    assert t.avg_entry == D("105.00") and t.avg_exit == D("120.00")
    assert not t.closed and t.closed_by is None and t.closed_ts is None
    assert t.gross == D(975)  # (120 - 105) x 65 on the part exited


def test_short_trip() -> None:
    (t,) = round_trips([fill(1, "sell", 65, "80"), fill(2, "buy", 65, "60", "TARGET")])
    assert t.direction == "short" and t.gross == D(1300)


def test_fill_through_flat_starts_the_next_trip() -> None:
    a, b = round_trips([fill(1, "buy", 65, "100"), fill(2, "sell", 130, "90")])
    assert a.closed and a.gross == D(-650)
    assert b.direction == "short" and b.entry_qty == 65 and b.avg_entry == D("90.00")
    assert not b.closed


def test_nothing() -> None:
    assert round_trips([]) == []
