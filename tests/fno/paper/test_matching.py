"""Fills on live quotes walk the market depth; candles use the open / level with slippage."""

from backend.fno.paper.matching import match, walk
from tests.fno.paper.helpers import D, at, bar, levels, order, quote

OFFERS = levels((100, 30), (100.5, 30), (101, 100))
BIDS = levels((99.5, 30), (99, 30), (98, 100))


def test_walk_takes_levels_best_first() -> None:
    assert walk(OFFERS, 30) == D(100)
    assert walk(OFFERS, 65) == D("100.31")  # 30 @ 100 + 30 @ 100.5 + 5 @ 101
    # the book is too thin: the rest fills at the last level
    assert walk(levels((100, 10)), 30) == D(100)
    assert walk((), 10) is None


def test_market_buy_on_a_quote_walks_the_offers() -> None:
    got = match(order(qty=65), quote(at(10, 0), 99.8, BIDS, OFFERS), D("0.0025"))
    assert got == (D("100.31"), "open")


def test_market_sell_on_a_quote_walks_the_bids() -> None:
    got = match(order(side="sell", qty=40), quote(at(10, 0), 99.8, BIDS, OFFERS), D(0))
    assert got == (D("99.38"), "open")  # 30 @ 99.5 + 10 @ 99


def test_limit_buy_fills_only_up_to_the_limit() -> None:
    px = quote(at(10, 0), 100, BIDS, OFFERS)
    assert match(order(kind="LIMIT", price=99.9), px, D(0)) is None
    # 30 @ 100 + 30 @ 100.5, the last 5 rest at the limit
    assert match(order(kind="LIMIT", price="100.5", qty=65), px, D(0)) == (D("100.27"), "open")


def test_candle_market_order_slips_at_least_a_tick() -> None:
    got = match(order(), bar(10, 0, 10, 11, 9, 10), D("0.0025"))
    assert got == (D("10.05"), "open")


def test_stop_on_a_candle_fills_at_the_trigger_or_the_gap() -> None:
    stop = order(side="sell", kind="SLM", trigger=90)
    assert match(stop, bar(10, 0, 95, 96, 89, 92), D(0)) == (D(90), "low")
    assert match(stop, bar(10, 1, 85, 88, 84, 86), D(0)) == (D(85), "open")
    assert match(stop, bar(10, 2, 95, 96, 91, 92), D(0)) is None


def test_stop_on_a_quote_fills_from_the_bids() -> None:
    stop = order(side="sell", kind="SLM", trigger=100, qty=40)
    assert match(stop, quote(at(10, 0), 99.6, BIDS, OFFERS), D(0)) == (D("99.38"), "open")
