"""One order against one price: limit, stop, stop-limit and market fills (buy and sell)."""

from decimal import Decimal

from backend.paper.matching import match
from backend.paper.types import Px
from tests.paper.helpers import NO_SLIP, D, bar, order

SLIP = Decimal("0.001")


def test_limit_buy_fills_at_limit_when_touched_and_at_open_when_better() -> None:
    o = order(kind="LIMIT", price=100)
    assert match(o, bar(10, 0, 101, 102, 100.5, 101), NO_SLIP) is None
    assert match(o, bar(10, 0, 101, 102, 99.5, 101), NO_SLIP) == (D(100), "low")
    assert match(o, bar(10, 0, 98, 99, 97, 98), NO_SLIP) == (D(98), "open")


def test_limit_sell_mirrors() -> None:
    o = order(side="sell", kind="LIMIT", price=110)
    assert match(o, bar(10, 0, 108, 110.2, 107, 109), NO_SLIP) == (D(110), "high")
    assert match(o, bar(10, 0, 112, 113, 111, 112), NO_SLIP) == (D(112), "open")


def test_stop_market_sell_slips_and_gaps_fill_at_open() -> None:
    o = order(side="sell", kind="SLM", trigger=95)
    assert match(o, bar(10, 0, 97, 98, 94, 95), SLIP) == (D("94.91"), "low")
    assert match(o, bar(10, 0, 92, 93, 91, 92), SLIP) == (D("91.91"), "open")
    assert match(o, bar(10, 0, 97, 98, 96, 97), SLIP) is None


def test_stop_limit_buy_triggers_then_waits_for_its_limit() -> None:
    o = order(kind="SL", trigger=105, price=106)
    assert match(o, bar(10, 0, 104, 105.5, 103, 105), NO_SLIP) == (D(105), "high")
    gap = order(kind="SL", trigger=105, price=106)
    assert match(gap, bar(10, 0, 108, 109, 107, 108), NO_SLIP) is None
    assert gap.status == "TRIGGERED"  # now a limit buy at 106
    assert match(gap, bar(10, 1, 107, 107, 105.8, 106), NO_SLIP) == (D(106), "low")


def test_market_uses_depth_on_ticks_else_open_with_slippage() -> None:
    buy, sell = order(), order(side="sell")
    tick = Px.tick(1, D(100), bid=D("99.95"), ask=D("100.05"))
    assert match(buy, tick, SLIP) == (D("100.05"), "open")
    assert match(sell, tick, SLIP) == (D("99.95"), "open")
    assert match(buy, Px.tick(1, D(100)), SLIP) == (D("100.10"), "open")
