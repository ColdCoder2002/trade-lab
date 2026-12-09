import importlib.util
from datetime import date
from pathlib import Path
from types import ModuleType

import pytest
from sqlalchemy.orm import Session, sessionmaker

ROOT = Path(__file__).resolve().parents[2]


def _load() -> ModuleType:
    spec = importlib.util.spec_from_file_location(
        "backfill_patterns", ROOT / "scripts" / "backfill_patterns.py"
    )
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_refuses_holidays_and_a_missing_database(monkeypatch: pytest.MonkeyPatch) -> None:
    mod = _load()
    assert mod.main(["2026-12-06"]) == 2  # a Sunday
    monkeypatch.setattr(mod, "get_engine", lambda: None)
    assert mod.main(["2026-12-07"]) == 2


def test_backfills_each_day_then_runs_the_journal(
    session_factory: sessionmaker[Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    mod = _load()
    engine = session_factory.kw["bind"]
    monkeypatch.setattr(mod, "get_engine", lambda: engine)
    monkeypatch.setattr(mod.board, "stock_tokens", lambda db: ["2885"])
    seen: list[date] = []

    def backfill(
        db: Session, day: date, tokens: list[str], cursor: str | None, budget: float
    ) -> tuple[int, str | None, bool, int]:
        seen.append(day)
        return 1, "2885", True, 0

    monkeypatch.setattr(mod.pattern_scan, "backfill", backfill)
    assert mod.main(["2026-12-08", "2026-12-07"]) == 0
    assert seen == [date(2026, 12, 7), date(2026, 12, 8)]  # oldest first
