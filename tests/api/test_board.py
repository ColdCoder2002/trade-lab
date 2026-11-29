import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker

from backend.db.models import PatternHit
from backend.services import board
from tests.helpers import OWNER
from tests.services.test_board import LAST, store

SECRET = "s" * 40


def test_board_api(client: TestClient, session_factory: sessionmaker[Session], monkeypatch) -> None:  # type: ignore[no-untyped-def]
    monkeypatch.setenv("CRON_SECRET", SECRET)
    assert client.get("/api/board").status_code == 401
    assert client.post("/api/cron/board-batch", json={}).status_code == 401
    assert client.post("/api/cron/proven-batch", json={}).status_code == 401
    client.post("/api/auth/login", json=OWNER)
    store(session_factory)
    empty = client.get("/api/board").json()
    assert empty["day"] is None and empty["rows"] == []

    auth = {"Authorization": f"Bearer {SECRET}"}
    proven = client.post("/api/cron/proven-batch", json={"budget_s": 50}, headers=auth).json()
    assert proven["done"] and proven["processed"] == 3
    run = client.post("/api/cron/board-batch", json={"budget_s": 50}, headers=auth).json()
    assert run["done"] and run["day"] == LAST.isoformat()

    body = client.get("/api/board").json()
    assert body["day"] == LAST.isoformat() and body["days"] == [LAST.isoformat()]
    assert body["score_version"] == 2 and body["stocks"] == 2
    top = body["rows"][0]
    assert top["symbol"] == "RELIANCE" and top["indices"] == ["NIFTY50"]
    assert top["hits"][0]["name"] and top["hits"][0]["proven"] is not None
    assert float(top["change_pct"]) > 6
    bear = client.get("/api/board?side=bear").json()
    assert bear["side"] == "bear"
    assert client.get("/api/board?day=2020-01-01").status_code == 404
    assert len(board.board_strategies()) >= 40


def test_pattern_recheck_waits_for_the_delivery_file(
    client: TestClient, session_factory: sessionmaker[Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("CRON_SECRET", SECRET)
    assert client.post("/api/cron/pattern-recheck", json={}).status_code == 401
    auth = {"Authorization": f"Bearer {SECRET}"}
    with session_factory() as db:
        db.add(PatternHit(day=LAST, token="2885", pattern="hammer", side="bull", state="confirmed"))  # noqa: S106
        db.commit()
    # no delivery file for the scan day yet: nothing to do
    res = client.post("/api/cron/pattern-recheck", json={}, headers=auth).json()
    assert res["done"] and res["processed"] == 0 and res["day"] == LAST.isoformat()
