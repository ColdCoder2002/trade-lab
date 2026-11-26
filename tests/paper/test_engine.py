"""Order flow through time: brackets (OCO), square-off, expiry, AMO, holdings checks."""

from decimal import Decimal

from backend.paper import engine
from backend.paper.types import Order, Px, TokenBook
from tests.paper.helpers import DAY, NO_SLIP, D, at, bar, order

NEXT = DAY.replace(day=6)


def run(book: TokenBook, prices: list[Px], until: int, start: int | None = None) -> None:
    engine.advance(book, prices, start or at(9, 0), until, NO_SLIP)


def legs(book: TokenBook) -> dict[str, Order]:
    return {o.role: o for o in book.orders if o.role in ("TARGET", "STOP")}


def test_bracket_entry_creates_legs_and_target_cancels_stop() -> None:
    entry = order(target=110, stop=95)
    book = TokenBook("1", [entry])
    run(
        book,
        [
            bar(9, 15, 100, 111, 94, 100),
            bar(9, 16, 100, 104, 99, 103),
            bar(9, 17, 103, 110.5, 102, 110),
        ],
        at(9, 18),
    )
    assert entry.status == "FILLED" and entry.fill_price == D(100)
    got = legs(book)
    # the entry candle reached both levels, but legs only start on the next candle
    assert got["TARGET"].status == "FILLED" and got["TARGET"].fill_price == D(110)
    assert got["STOP"].status == "CANCELLED" and got["STOP"].reason == "Other bracket leg filled"
    assert book.position["MIS"] == 0
    assert [(f.qty, f.price) for f in book.fills] == [(10, D(100)), (10, D(110))]


def test_both_legs_in_one_candle_follow_the_path_rule() -> None:
    # open nearer the low -> the low came first -> stop
    entry = order(target=110, stop=95)
    book = TokenBook("1", [entry])
    run(book, [bar(9, 15, 100, 100, 100, 100), bar(9, 16, 96, 111, 94, 100)], at(9, 17))
    assert legs(book)["STOP"].status == "FILLED"
    assert legs(book)["TARGET"].status == "CANCELLED"


def test_intraday_square_off_at_1515_and_pending_mis_orders_cancelled() -> None:
    entry = order()
    waiting = order(kind="LIMIT", price=50, qty=5)
    book = TokenBook("1", [entry, waiting])
    run(
        book,
        [
            bar(9, 15, 100, 101, 99, 100),
            bar(15, 14, 104, 105, 103, 104),
            bar(15, 15, 105, 106, 104, 105),
        ],
        at(15, 31),
    )
    sq = [o for o in book.orders if o.role == "SQUAREOFF"]
    assert len(sq) == 1 and sq[0].status == "FILLED" and sq[0].fill_price == D(105)
    assert waiting.status == "CANCELLED" and waiting.reason == "Intraday square-off"
    assert book.position["MIS"] == 0


def test_square_off_without_later_candles_uses_last_price_at_close() -> None:
    book = TokenBook("1", [order()])
    run(book, [bar(9, 15, 100, 101, 99, 100), bar(14, 0, 102, 103, 101, 102)], at(16, 0))
    sq = next(o for o in book.orders if o.role == "SQUAREOFF")
    assert sq.status == "FILLED" and sq.fill_price == D(102)


def test_day_orders_expire_at_close_but_delivery_legs_stay() -> None:
    limit = order(product="CNC", kind="LIMIT", price=90)
    entry = order(product="CNC", stop=95)
    book = TokenBook("1", [limit, entry])
    run(book, [bar(9, 15, 100, 101, 99, 100)], at(15, 31))
    assert limit.status == "CANCELLED" and limit.reason == "Expired at close"
    stop = legs(book)["STOP"]
    assert stop.live and stop.valid_day is None
    # next day it gaps below the stop: filled at the open
    run(book, [bar(9, 15, 93, 94, 92, 93, NEXT)], at(9, 16, NEXT), start=at(15, 31))
    assert stop.status == "FILLED" and stop.fill_price == D(93)
    assert book.position["CNC"] == 0


def test_after_market_order_waits_for_the_next_open() -> None:
    amo = order(product="CNC", active_from=at(9, 15, NEXT), valid_day=NEXT)
    book = TokenBook("1", [amo])
    run(
        book,
        [bar(15, 29, 100, 100, 100, 100), bar(9, 15, 103, 104, 102, 103, NEXT)],
        at(9, 16, NEXT),
    )
    assert amo.fill_price == D(103)


def test_delivery_sell_needs_holdings_and_exits_need_a_position() -> None:
    sell = order(product="CNC", side="sell", qty=5)
    exit_ = order(role="EXIT", side="sell")
    book = TokenBook("1", [sell, exit_], {"CNC": 3, "MIS": 0})
    run(book, [bar(9, 15, 100, 100, 100, 100)], at(9, 16))
    assert sell.status == "REJECTED"
    assert exit_.status == "CANCELLED" and exit_.reason == "No open position"


def test_exit_is_capped_to_the_open_quantity() -> None:
    exit_ = order(role="EXIT", side="sell", qty=50)
    book = TokenBook("1", [exit_], {"CNC": 0, "MIS": 20})
    run(book, [bar(9, 15, 100, 100, 100, 100)], at(9, 16))
    assert exit_.qty == 20 and book.position["MIS"] == 0


def test_short_intraday_with_bracket() -> None:
    entry = order(side="sell", target=90, stop=104)
    book = TokenBook("1", [entry])
    run(book, [bar(9, 15, 100, 100, 100, 100), bar(9, 16, 100, 105, 99, 104)], at(9, 17))
    stop = legs(book)["STOP"]
    assert stop.side == "buy" and stop.status == "FILLED" and stop.fill_price == D(104)
    assert book.position["MIS"] == 0


def test_live_tick_fills_market_at_ask() -> None:
    book = TokenBook("1", [order(active_from=at(10, 0))])
    now = at(10, 0)
    run(book, [Px.tick(now, D(100), D("99.9"), D("100.1"))], now)
    assert book.fills[0].price == Decimal("100.1")


def test_mtf_sell_needs_mtf_shares() -> None:
    sell = order(product="MTF", side="sell", qty=5)
    book = TokenBook("1", [sell], {"CNC": 10})
    engine.execute(book, sell, D(100), at(10, 0), at(10, 1))
    assert sell.status == "REJECTED" and book.position["MTF"] == 0
