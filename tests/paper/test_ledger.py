"""Wallet maths: FIFO P&L, cash, margin, holdings by day."""

from datetime import date
from decimal import Decimal

from backend.paper import ledger
from backend.paper.types import Product, Side
from tests.paper.helpers import DAY, D, order

NEXT = DAY.replace(day=6)


def fill(
    side: Side,
    qty: int,
    price: float,
    product: Product = "CNC",
    day: date = DAY,
    charges: float = 0,
) -> ledger.LedgerFill:
    return ledger.LedgerFill("1", "ABC", product, side, qty, D(str(price)), day, D(str(charges)))


def test_fifo_realised_profit_and_cash() -> None:
    fills = [
        fill("buy", 10, 100, charges=5),
        fill("buy", 10, 120, charges=5),
        fill("sell", 15, 130, day=NEXT, charges=7),
    ]
    book = ledger.build(fills, D(100000), D(5), NEXT)
    pos = book.positions[("1", "CNC")]
    # 10 x (130-100) + 5 x (130-120)
    assert pos.realized == D(350) and pos.realized_today == D(350)
    assert pos.qty == 5 and pos.avg == D(120)
    assert book.cash == D(100000) + D(350) - D(17) - D(600)


def test_intraday_short_margin_and_profit() -> None:
    book = ledger.build([fill("sell", 10, 200, "MIS")], D(100000), D(5), DAY)
    assert book.qty("1", "MIS") == -10
    assert book.intraday_margin == D(400)
    assert book.cash == D(99600)
    closed = ledger.build(
        [fill("sell", 10, 200, "MIS"), fill("buy", 10, 190, "MIS")], D(100000), D(5), DAY
    )
    assert closed.realized == D(100) and closed.cash == D(100100)


def test_holdings_split_by_buy_day() -> None:
    book = ledger.build([fill("buy", 4, 100), fill("buy", 6, 110, day=NEXT)], D(0), D(5), NEXT)
    pos = book.positions[("1", "CNC")]
    assert sum(lot.qty for lot in pos.lots_where(NEXT, held_before=True)) == 4
    assert sum(lot.qty for lot in pos.lots_where(NEXT, held_before=False)) == 6


def test_order_margin_counts_only_the_opening_part() -> None:
    lev = Decimal(5)
    assert ledger.order_margin(order(product="CNC", qty=10), 0, D(100), lev) == D(1000)
    assert ledger.order_margin(order(product="CNC", side="sell", qty=10), 10, D(100), lev) == 0
    # long 4 intraday, sell 10: 4 close, 6 open a short
    assert ledger.order_margin(order(side="sell", qty=10), 4, D(100), lev) == D(120)
    assert ledger.order_margin(order(role="STOP", side="sell"), 10, D(100), lev) == 0


def test_mtf_margin_and_daily_interest_on_the_funded_part() -> None:
    later = date(2026, 1, 15)  # 10 calendar days after the buy
    buy = fill("buy", 100, 100, product="MTF", charges=10)
    book = ledger.build([buy], D(100000), D(5), later)
    # 10,000 of shares: 2,500 own money (4x), 7,500 funded; 7,500 x 0.041% x 10 days = 30.75.
    assert (book.mtf_margin, book.mtf_funded, book.interest) == (
        D("2500.00"),
        D("7500.00"),
        D("30.75"),
    )
    assert book.cash == D(100000) - 10 - D("2500.00") - D("30.75")
    sold = ledger.build(
        [buy, fill("sell", 100, 110, product="MTF", day=later)], D(100000), D(5), date(2026, 2, 1)
    )
    # Interest stops the day before the sell; the own money comes back with the profit.
    assert (sold.mtf_margin, sold.interest, sold.realized) == (D("0.00"), D("30.75"), D(1000))
    assert sold.cash == D(100000) + 1000 - 10 - D("30.75")
    assert ledger.order_margin(order(product="MTF", qty=100), 0, D(100), D(5)) == D("2500.00")
    assert ledger.order_margin(order(product="MTF", side="sell", qty=100), 100, D(100), D(5)) == D(
        0
    )


def test_check_reconciles_the_book_with_the_fills() -> None:
    fills = [
        fill("buy", 10, 100, charges=5),
        fill("sell", 10, 112, day=NEXT, charges=6),
        fill("buy", 5, 200, product="MIS", charges=1),
    ]
    book = ledger.build(fills, D(100000), D(5), NEXT)
    assert ledger.check(fills, book) == []
    # A book that lost a fill no longer reconciles.
    broken = ledger.build(fills[:1] + fills[2:], D(100000), D(5), NEXT)
    problems = ledger.check(fills, broken)
    assert any("shares 10 != fills 0" in p for p in problems) and any(
        "charges" in p for p in problems
    )
