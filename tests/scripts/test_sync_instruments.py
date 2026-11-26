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


def test_defence_theme_overrides_the_nifty_500_industry() -> None:
    master = [
        {"exch_seg": "NSE", "symbol": "HAL-EQ", "token": "2303", "name": "HAL"},
        {"exch_seg": "NSE", "symbol": "TCS-EQ", "token": "11536", "name": "TCS"},
    ]
    items = {i["symbol"]: i for i in load().build(master)["instruments"]}
    assert items["HAL"]["industry"] == "Defence"  # Capital Goods in the Nifty 500 list
    assert items["HAL"]["name"] == "Hindustan Aeronautics Ltd."
    assert items["TCS"]["industry"] == "Information Technology"
