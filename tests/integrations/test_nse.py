# ruff: noqa: E501  (sample rows are copied from the real NSE file)
from datetime import date

from backend.integrations import nse

SAMPLE = """SYMBOL, SERIES, DATE1, PREV_CLOSE, OPEN_PRICE, HIGH_PRICE, LOW_PRICE, LAST_PRICE, CLOSE_PRICE, AVG_PRICE, TTL_TRD_QNTY, TURNOVER_LACS, NO_OF_TRADES, DELIV_QTY, DELIV_PER
BBTC, EQ, 27-Nov-2026, 1310.20, 1304.00, 1312.10, 1292.50, 1305.00, 1300.10, 1302.37, 16402, 213.62, 2714, 6215, 37.89
TTLSTOCK, BE, 27-Nov-2026, 10.00, 10.00, 10.00, 10.00, 10.00, 10.00, 10.00, 500, 0.05, 3, 500, 100.00
GSEC1, GS, 27-Nov-2026, 100.00, 100.00, 100.00, 100.00, 100.00, 100.00, 100.00, 5, 0.01, 1, -, -
NOTRADE, EQ, 27-Nov-2026, 50.00, 50.00, 50.00, 50.00, 50.00, 50.00, 50.00, 0, 0.00, 0, -, -
"""


def test_parse_delivery_keeps_equity_series_with_figures() -> None:
    day, rows = nse.parse_delivery(SAMPLE)
    assert day == date(2026, 11, 27)
    assert rows == {"BBTC": (6215, 3789), "TTLSTOCK": (500, 10000)}


def test_parse_delivery_rejects_other_files() -> None:
    assert nse.parse_delivery("") == (None, {})
    assert nse.parse_delivery("10,27112026,VAR\n20,RELIANCE,EQ") == (None, {})


def test_delivery_url() -> None:
    assert nse.delivery_url(date(2026, 11, 27)).endswith("sec_bhavdata_full_27112026.csv")
