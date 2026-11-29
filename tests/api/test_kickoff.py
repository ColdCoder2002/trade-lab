"""Daily kickoff (Vercel Cron): starts the Daily candles workflow once on trading days."""

from datetime import date, datetime

import pytest
from fastapi.testclient import TestClient

from backend.api.routes import cron
from backend.integrations import github

SECRET = "s" * 40
AUTH = {"Authorization": f"Bearer {SECRET}"}


@pytest.fixture
def calls(monkeypatch: pytest.MonkeyPatch) -> list[tuple[str, object]]:
    monkeypatch.setenv("CRON_SECRET", SECRET)
    monkeypatch.setenv("GITHUB_DISPATCH_TOKEN", "github_pat_test")
    seen: list[tuple[str, object]] = []
    started: dict[str, bool] = {"today": False}

    def since(workflow: str, day: date) -> bool:
        seen.append(("since", (workflow, day)))
        return started["today"]

    def dispatch(workflow: str, ref: str = "main") -> bool:
        seen.append(("dispatch", workflow))
        started["today"] = True
        return True

    monkeypatch.setattr(github, "dispatched_since", since)
    monkeypatch.setattr(github, "dispatch", dispatch)
    return seen


def at(monkeypatch: pytest.MonkeyPatch, when: datetime) -> None:
    monkeypatch.setattr(cron, "_now", lambda: when.replace(tzinfo=cron.IST))


def test_starts_the_daily_workflow_once_on_a_trading_day(
    client: TestClient, calls: list[tuple[str, object]], monkeypatch: pytest.MonkeyPatch
) -> None:
    assert client.get("/api/cron/kickoff").status_code == 401
    at(monkeypatch, datetime(2026, 11, 30, 16, 52))  # Monday after the close
    first = client.get("/api/cron/kickoff", headers=AUTH).json()
    assert first == {"status": "dispatched", "reason": ""}
    assert ("dispatch", "daily-candles.yml") in calls
    again = client.get("/api/cron/kickoff", headers=AUTH).json()
    assert again == {"status": "skipped", "reason": "already started today"}
    assert sum(1 for k, _ in calls if k == "dispatch") == 1


def test_holidays_and_a_missing_token(
    client: TestClient, calls: list[tuple[str, object]], monkeypatch: pytest.MonkeyPatch
) -> None:
    at(monkeypatch, datetime(2026, 11, 29, 16, 52))  # Sunday
    assert client.get("/api/cron/kickoff", headers=AUTH).json()["reason"] == "market holiday"
    assert calls == []
    monkeypatch.delenv("GITHUB_DISPATCH_TOKEN")
    at(monkeypatch, datetime(2026, 11, 30, 16, 52))
    assert client.get("/api/cron/kickoff", headers=AUTH).status_code == 503
