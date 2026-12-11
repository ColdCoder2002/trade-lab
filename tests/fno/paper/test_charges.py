"""Index option charges (rates as of Dec 2026)."""

from datetime import date

from backend.fno.paper.charges import option_charges
from tests.fno.paper.helpers import D

DAY = date(2026, 12, 11)


def test_buy_pays_brokerage_fees_stamp_and_gst() -> None:
    ch = option_charges("buy", 65, D(100), DAY)  # premium 6,500
    assert ch.brokerage == D(20) and ch.stt == D(0)
    assert ch.exchange == D("2.28") and ch.sebi == D("0.01") and ch.stamp == D(0)
    assert ch.gst == D("4.01")  # 18% of 22.29


def test_sell_pays_stt_on_the_premium() -> None:
    ch = option_charges("sell", 650, D(100), DAY)  # premium 65,000
    assert ch.stt == D(65) and ch.stamp == D(0)


def test_settlement_pays_only_stt_on_a_long_in_the_money() -> None:
    assert option_charges("sell", 65, D(150), DAY, "SETTLE").total == D(12)  # 0.125% of 9,750
    assert option_charges("buy", 65, D(150), DAY, "SETTLE").total == D(0)
