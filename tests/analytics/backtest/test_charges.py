"""Charges checked by hand against a contract-note style calculation."""

from datetime import date
from decimal import Decimal

from backend.analytics.backtest.charges import Charges, brokerage, order_charges
from backend.reference.brokers import PROFILES, Brokerage

D = Decimal
DAY = date(2026, 1, 5)
ANGEL = PROFILES["angel_one"]


def test_angel_delivery_buy() -> None:
    # turnover 1,00,000: brokerage min(0.1% = 100, cap 20) = 20; STT 0.1% = 100; stamp 0.015% = 15
    # exchange 0.00297% = 2.97; SEBI = 0.10; GST 18% of 23.07 = 4.15
    c = order_charges(ANGEL, "CNC", "buy", 100, D(1000), DAY)
    assert c == Charges(D(20), D(100), D("2.97"), D("0.10"), D(15), D("4.15"), D(0))
    assert c.total == D("142.22")


def test_angel_delivery_sell_has_dp_and_no_stamp() -> None:
    # GST on 20 + 2.97 + 0.10 + DP 20 = 43.07 -> 7.75
    c = order_charges(ANGEL, "CNC", "sell", 100, D(1000), DAY)
    assert (c.stamp, c.dp, c.gst, c.total) == (D(0), D(20), D("7.75"), D("150.82"))


def test_angel_intraday() -> None:
    sell = order_charges(ANGEL, "MIS", "sell", 100, D(1000), DAY)
    assert (sell.brokerage, sell.stt, sell.stamp, sell.total) == (D(20), D(25), D(0), D("52.22"))
    buy = order_charges(ANGEL, "MIS", "buy", 100, D(1000), DAY)
    assert (buy.stt, buy.stamp, buy.total) == (D(0), D(3), D("30.22"))


def test_brokerage_rules() -> None:
    assert brokerage(ANGEL.cnc, D(500)) == D(2)  # 0.1% = 0.50, minimum Rs 2
    assert brokerage(Brokerage(flat=D(20)), D(10)) == D(10)  # never more than the turnover
    assert brokerage(PROFILES["full_service"].cnc, D(100000)) == D(300)
    assert brokerage(PROFILES["zero_delivery"].cnc, D(100000)) == D(0)


def test_stt_and_stamp_rounded_to_rupee() -> None:
    # 7 x 1234.50 = 8641.50: STT 8.6415 -> 9; stamp 1.296 -> 1
    c = order_charges(ANGEL, "CNC", "buy", 7, D("1234.50"), DAY)
    assert (c.stt, c.stamp) == (D(9), D(1))


def test_old_trade_uses_old_rates() -> None:
    # 2012: STT 0.125%, exchange 0.00325%, SEBI 0.00015%, service tax 12.36%
    c = order_charges(ANGEL, "CNC", "buy", 100, D(1000), date(2012, 1, 2))
    assert (c.stt, c.exchange, c.sebi) == (D(125), D("3.25"), D("0.15"))
    assert c.gst == D("2.89")  # 12.36% of 23.40


def test_zero_quantity_is_free() -> None:
    assert order_charges(ANGEL, "CNC", "buy", 0, D(100), DAY).total == 0


def test_zerodha_and_groww() -> None:
    zerodha, groww = PROFILES["zerodha"], PROFILES["groww"]
    # Zerodha: free delivery; DP 13 + 18% GST on the sell
    buy = order_charges(zerodha, "CNC", "buy", 100, D(1000), DAY)
    assert buy.brokerage == 0
    sell = order_charges(zerodha, "CNC", "sell", 100, D(1000), DAY)
    assert sell.dp == D(13) and sell.gst == D("2.89")  # 18% of 0 + 2.97 + 0.10 + 13
    # Groww: 0.1% capped at Rs 20, at least Rs 5
    assert order_charges(groww, "CNC", "buy", 100, D(1000), DAY).brokerage == D(20)
    assert order_charges(groww, "CNC", "buy", 1, D(1000), DAY).brokerage == D(5)
    assert order_charges(groww, "MIS", "buy", 10, D(100), DAY).brokerage == D(5)
