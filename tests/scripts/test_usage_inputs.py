from datetime import UTC, datetime
from typing import Any

import pytest

from scripts import usage_inputs as ui

NOW = datetime(2026, 12, 11, 17, 0, tzinfo=UTC)


def test_minutes_round_up_per_job() -> None:
    assert ui._minutes("2026-12-11T10:00:00Z", "2026-12-11T10:00:05Z") == 1
    assert ui._minutes("2026-12-11T10:00:00Z", "2026-12-11T10:02:01Z") == 3
    assert ui._minutes(None, "2026-12-11T10:00:00Z") == 0


def test_github_minutes_counts_ci_jobs_apart(monkeypatch: pytest.MonkeyPatch) -> None:
    runs = {
        "workflow_runs": [
            {"id": 1, "path": ".github/workflows/ci.yml", "status": "completed"},
            {
                "id": 2,
                "path": ".github/workflows/backup.yml",
                "status": "completed",
                "run_started_at": "2026-12-07T02:44:00Z",
                "updated_at": "2026-12-07T02:44:06Z",
            },
            {"id": 3, "path": ".github/workflows/x.yml", "status": "in_progress"},
        ]
    }
    jobs = {
        "jobs": [
            {"started_at": "2026-12-10T10:00:00Z", "completed_at": "2026-12-10T10:04:30Z"},
            {"started_at": "2026-12-10T10:00:00Z", "completed_at": "2026-12-10T10:01:00Z"},
        ]
    }

    def fake(url: str, headers: dict[str, str], body: bytes | None = None) -> Any:
        assert "created=>=2026-12-01" in url or "/jobs" in url
        return jobs if "/jobs" in url else runs

    monkeypatch.setattr(ui, "_get", fake)
    assert ui.github_minutes("o/r", "t", NOW) == 5 + 1 + 1


def test_backup_age_uses_newest_live_artifact(monkeypatch: pytest.MonkeyPatch) -> None:
    arts = {
        "artifacts": [
            {"created_at": "2026-12-07T02:45:00Z", "expired": False},
            {"created_at": "2026-12-10T17:00:00Z", "expired": True},
        ]
    }
    monkeypatch.setattr(ui, "_get", lambda *a, **k: arts)
    assert ui.backup_age_days("o/r", "t", NOW) == 4.6
    monkeypatch.setattr(ui, "_get", lambda *a, **k: {"artifacts": []})
    assert ui.backup_age_days("o/r", "t", NOW) is None


def test_repo_public(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(ui, "_get", lambda *a, **k: {"private": False})
    assert ui.repo_public("o/r", "t") is True
    monkeypatch.setattr(ui, "_get", lambda *a, **k: {"private": True})
    assert ui.repo_public("o/r", "t") is False
