"""Wallet maths: FIFO P&L, premium and margin held, today's trades and wins, reconciliation."""

from decimal import Decimal

from backend.fno.paper import ledger
from backend.fno.paper.types import Order
from tests.fno.paper.helpers import CE, DAY, PE, D

PREV = DAY.replace(day=2)


def fill(
    side: str, qty: int, price: str, day: object = DAY, role: str = "ENTRY", c: object = CE
) -> ledger.LedgerFill:
    return ledger.LedgerFill(c, "MIS", side, qty, D(price), day, D(20), role)  # type: ignore[arg-type]


def test_long_round_trip() -> None:
    rows = [fill("buy", 130, "100"), fill("sell", 65, "110"), fill("sell", 65, "90", role="STOP")]
    b = ledger.build(rows, D(500000), D(10), DAY)
    p = b.positions[(CE.token, "MIS")]
    assert p.qty == 0 and p.realized == D(0)  # +650 - 650
    assert p.closes_today == [D(650), D(-650)] and p.stops_today == 1
    assert b.cash == D(500000) - D(60)
    assert ledger.check(rows, b) == []


def test_open_long_holds_its_premium() -> None:
    b = ledger.build([fill("buy", 65, "100")], D(500000), D(10), DAY)
    assert b.premium_held == D(6500)
    assert b.cash == D(500000) - D(6500) - D(20)


def test_open_short_blocks_margin_on_the_strike_value() -> None:
    b = ledger.build([fill("sell", 65, "80", c=PE)], D(500000), D(10), DAY)
    assert b.margin_held == D(169000)  # 26000 x 65 x 10%
    assert b.cash == D(500000) - D(169000) - D(20)


def test_only_today_counts_as_today() -> None:
    rows = [fill("buy", 65, "100", day=PREV), fill("sell", 65, "120")]
    p = ledger.build(rows, D(500000), D(10), DAY).positions[(CE.token, "MIS")]
    assert p.realized_today == D(1300) and p.charges_today == D(20)


def test_order_money_counts_only_the_opening_part() -> None:
    o = Order(CE.token, "sell", "MIS", "MARKET", 130)
    # 65 close the long, 65 open a short
    assert ledger.order_money(o, CE, 65, D(100), D(10)) == D(169000)
    assert ledger.order_money(
        Order(CE.token, "buy", "MIS", "MARKET", 65), CE, 0, D(100), D(10)
    ) == D(6500)
    assert ledger.order_money(
        Order(CE.token, "sell", "MIS", "MARKET", 65), CE, 65, D(100), D(10)
    ) == Decimal(0)


def test_check_finds_a_wrong_quantity() -> None:
    rows = [fill("buy", 65, "100")]
    b = ledger.build(rows, D(500000), D(10), DAY)
    b.positions[(CE.token, "MIS")].lots[0].qty = 10
    assert ledger.check(rows, b)
