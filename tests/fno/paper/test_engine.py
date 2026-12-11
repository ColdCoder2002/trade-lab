"""Order flow through time: exits (OCO), trailing stop, square-off, expiry settlement."""

from datetime import date
from decimal import Decimal

from backend.fno.paper import engine
from backend.fno.paper.types import ContractBook, Order, Px
from tests.fno.paper.helpers import DAY, EXPIRY, NO_SLIP, PE, D, at, bar, book, order

SPOT: dict[date, Decimal] = {EXPIRY: D(26150)}


def spot(day: date) -> Decimal | None:
    return SPOT.get(day)


def run(b: ContractBook, prices: list[Px], until: int, start: int | None = None) -> None:
    engine.advance(b, prices, start or at(9, 0), until, NO_SLIP, spot)


def legs(b: ContractBook) -> dict[str, Order]:
    return {o.role: o for o in b.orders if o.role in ("TARGET", "STOP")}


def test_entry_creates_exits_and_the_target_cancels_the_stop() -> None:
    entry = order(target=110, stop=95)
    b = book(entry)
    run(
        b,
        [
            bar(9, 15, 100, 111, 94, 100),
            bar(9, 16, 100, 104, 99, 103),
            bar(9, 17, 103, 110.5, 102, 110),
        ],
        at(9, 18),
    )
    assert entry.status == "FILLED" and entry.fill_price == D(100)
    got = legs(b)
    # the entry candle reached both levels, but exits only start on the next candle
    assert got["TARGET"].status == "FILLED" and got["TARGET"].fill_price == D(110)
    assert got["STOP"].status == "CANCELLED" and got["STOP"].reason == "Other exit filled"
    assert b.position["MIS"] == 0


def test_trailing_stop_moves_up_with_the_high_and_never_back() -> None:
    entry = order(stop=90, trail=5)
    b = book(entry)
    run(
        b,
        [
            bar(9, 15, 100, 100, 100, 100),
            bar(9, 16, 100, 104, 99, 103),
            bar(9, 17, 103, 112, 103, 111),
        ],
        at(9, 18),
    )
    stop = legs(b)["STOP"]
    assert stop.trigger == D(107)  # 112 - 5
    run(b, [bar(9, 18, 111, 111, 108, 109)], at(9, 19), at(9, 18))
    assert stop.trigger == D(107) and stop.live
    run(b, [bar(9, 19, 109, 109, 106, 106)], at(9, 20), at(9, 19))
    assert stop.status == "FILLED" and stop.fill_price == D(107)


def test_trailing_stop_is_checked_before_it_moves() -> None:
    # one candle goes up 10 and down 8: the old stop (90) holds, then the stop moves to 105
    entry = order(stop=90, trail=5)
    b = book(entry)
    run(b, [bar(9, 15, 100, 100, 100, 100), bar(9, 16, 100, 110, 92, 95)], at(9, 17))
    stop = legs(b)["STOP"]
    assert stop.live and stop.trigger == D(105)


def test_short_trailing_stop_moves_down() -> None:
    entry = order(side="sell", stop=110, trail=4)
    b = book(entry)
    run(b, [bar(9, 15, 100, 100, 100, 100), bar(9, 16, 100, 101, 90, 92)], at(9, 17))
    stop = legs(b)["STOP"]
    assert stop.side == "buy" and stop.trigger == D(94)


def test_intraday_square_off_at_1515() -> None:
    entry = order()
    b = book(entry)
    run(b, [bar(9, 15, 100, 100, 100, 100), bar(15, 14, 120, 121, 119, 120)], at(15, 31))
    off = [o for o in b.orders if o.role == "SQUAREOFF"]
    assert off and off[0].status == "FILLED" and off[0].fill_price == D(120)
    assert b.position["MIS"] == 0


def test_overnight_position_settles_at_intrinsic_value_on_expiry() -> None:
    entry = order(product="NRML", valid_day=DAY)
    b = book(entry)
    run(b, [bar(9, 15, 100, 100, 100, 100)], at(9, 16))
    assert b.position["NRML"] == 65
    run(b, [bar(15, 20, 160, 160, 150, 152, day=EXPIRY)], at(15, 31, EXPIRY), at(9, 16))
    settle = [o for o in b.orders if o.role == "SETTLE"]
    assert settle[0].status == "FILLED" and settle[0].fill_price == D(150)  # 26150 - 26000
    assert b.position["NRML"] == 0


def test_put_out_of_the_money_settles_at_zero() -> None:
    entry = order(token=PE.token, product="NRML", side="sell")
    b = book(entry, contract=PE)
    run(b, [bar(9, 15, 80, 80, 80, 80)], at(15, 31, EXPIRY))
    settle = [o for o in b.orders if o.role == "SETTLE"]
    assert settle[0].side == "buy" and settle[0].fill_price == D(0)
    assert b.position["NRML"] == 0


def test_a_missed_expiry_is_settled_late() -> None:
    b = book()
    b.position["NRML"] = 65
    engine.settle_late(b, spot)
    assert b.position["NRML"] == 0 and b.fills[0].price == D(150)


def test_pending_orders_expire_at_the_close() -> None:
    entry = order(kind="LIMIT", price=50)
    b = book(entry)
    run(b, [bar(9, 15, 100, 100, 99, 100)], at(15, 31))
    assert entry.status == "CANCELLED"
