import importlib.util
from pathlib import Path
from types import ModuleType

ROOT = Path(__file__).resolve().parents[2]


def load() -> ModuleType:
    spec = importlib.util.spec_from_file_location(
        "sync_instruments", ROOT / "scripts" / "sync_instruments.py"
    )
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_industry_from_total_market_with_finer_themes() -> None:
    master = [
        {"exch_seg": "NSE", "symbol": "HAL-EQ", "token": "2303", "name": "HAL"},
        {"exch_seg": "NSE", "symbol": "TCS-EQ", "token": "11536", "name": "TCS"},
        {"exch_seg": "NSE", "symbol": "SBIN-EQ", "token": "3045", "name": "SBIN"},
        {"exch_seg": "NSE", "symbol": "AXISCADES-EQ", "token": "1", "name": "AXISCADES"},
        {"exch_seg": "NSE", "symbol": "TINYCO-EQ", "token": "2", "name": "TINY CO"},
    ]
    items = {i["symbol"]: i for i in load().build(master)["instruments"]}
    assert items["HAL"]["industry"] == "Defence"  # Capital Goods in the Nifty 500 list
    assert items["HAL"]["name"] == "Hindustan Aeronautics Ltd."
    assert items["TCS"]["industry"] == "Information Technology"
    assert items["SBIN"]["industry"] == "Banks"  # Financial Services, but in the bank lists
    # Outside Nifty 500 but in Nifty Total Market: still gets an industry (also Defence here).
    assert items["AXISCADES"]["industry"] == "Defence"
    assert items["TINYCO"]["industry"] == ""


def test_company_name_from_the_nse_equity_list_outside_the_indices() -> None:
    master = [{"exch_seg": "NSE", "symbol": "BBTC-EQ", "token": "380", "name": "BBTC"}]
    items = {i["symbol"]: i for i in load().build(master)["instruments"]}
    assert items["BBTC"]["name"] == "The Bombay Burmah Trading Corporation Limited"
