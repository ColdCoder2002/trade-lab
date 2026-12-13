"""Weekly pattern edges: the cron batch and a stock's top patterns for the Pattern Lab."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker

from backend.services import candles
from tests.api.test_patterns import history
from tests.helpers import OWNER
from tests.services.test_board import store

SECRET = "s" * 40


def test_weekly_job_then_top_patterns(
    client: TestClient, session_factory: sessionmaker[Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("CRON_SECRET", SECRET)
    assert client.post("/api/cron/pattern-edges", json={}).status_code == 401
    assert client.get("/api/patterns/edges", params={"symbol": "RELIANCE"}).status_code == 401
    client.post("/api/auth/login", json=OWNER)
    store(session_factory)
    with session_factory() as db:
        candles.save(db, "2885", "1d", history(400))  # RELIANCE: a hammer every 12 candles
        db.commit()
    before = client.get("/api/patterns/edges", params={"symbol": "RELIANCE"}).json()
    assert before["updated"] is None and before["rows"] == []

    auth = {"Authorization": f"Bearer {SECRET}"}
    first = client.post("/api/cron/pattern-edges", json={"budget_s": 50}, headers=auth).json()
    assert first["done"] and first["processed"] == 3 and first["remaining"] == 0

    body = client.get("/api/patterns/edges", params={"symbol": "RELIANCE"}).json()
    assert body["updated"] is not None and body["since"] is not None
    assert body["baseline"] is not None and body["baseline_trades"] > 100
    assert (body["min_trades"], body["min_profit_factor"], body["min_recent"]) == (8, 1.5, 2)
    hammer = next(r for r in body["rows"] if r["pattern"] == "hammer")
    assert hammer["name"] == "Hammer" and hammer["qualified"] and hammer["rank"] in (1, 2)
    assert hammer["fails"] == [] and hammer["trades"] >= 30
    ranks = [r["rank"] for r in body["rows"] if r["rank"] is not None]
    assert ranks == sorted(ranks) and len(ranks) <= 5


def test_pattern_journal_cron_needs_the_secret_and_resumes(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("CRON_SECRET", SECRET)
    assert client.post("/api/cron/pattern-journal", json={}).status_code == 401
    auth = {"Authorization": f"Bearer {SECRET}"}
    res = client.post("/api/cron/pattern-journal", json={"budget_s": 50}, headers=auth).json()
    assert res["done"] and res["new_signals"] == 0 and res["changes"] == 0


def test_empty_pattern_records_warn_the_owner_once_a_night(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("CRON_SECRET", SECRET)
    sent: list[str] = []

    def notify(db: object, kind: str, text: str) -> bool:
        sent.append(text)
        return True

    monkeypatch.setattr("backend.services.alerts.notify_owner", notify)
    auth = {"Authorization": f"Bearer {SECRET}"}
    client.post("/api/cron/pattern-journal", json={"budget_s": 50}, headers=auth)
    client.post("/api/cron/pattern-journal", json={"cursor": "5", "budget_s": 50}, headers=auth)
    assert len(sent) == 1 and "No pattern alerts" in sent[0] and "empty" in sent[0]


def test_pattern_records_health(session_factory: sessionmaker[Session]) -> None:
    from datetime import UTC, datetime, timedelta

    from backend.db.models import PatternEdge
    from backend.services import pattern_edges

    now = datetime(2026, 12, 13, tzinfo=UTC)
    reliance = "2885"
    with session_factory() as db:
        assert "empty" in (pattern_edges.health(db, now) or "")
        db.add(PatternEdge(token=reliance, data="{}", first_ts=0, last_ts=0, updated_at=now))
        db.commit()
        assert pattern_edges.health(db, now) is None
        assert "9 days old" in (pattern_edges.health(db, now + timedelta(days=9)) or "")
