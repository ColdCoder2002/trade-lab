import importlib.util
from datetime import date
from pathlib import Path
from types import ModuleType

from tests.integrations.test_nse import SAMPLE

ROOT = Path(__file__).resolve().parents[2]


def load() -> ModuleType:
    spec = importlib.util.spec_from_file_location(
        "sync_delivery", ROOT / "scripts" / "sync_delivery.py"
    )
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_weekdays_skip_weekends() -> None:
    days = list(load().weekdays(date(2026, 11, 27), date(2026, 12, 1)))
    assert days == [date(2026, 11, 27), date(2026, 11, 30), date(2026, 12, 1)]


def test_rows_collect_days_per_symbol() -> None:
    mod = load()
    rows: dict[str, list[list[object]]] = {}
    assert mod.add(rows, SAMPLE) == date(2026, 11, 27)
    assert rows["BBTC"] == [["2026-11-27", 6215, 3789]]
