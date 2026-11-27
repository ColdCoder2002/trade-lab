from datetime import date

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker

from backend.services import candles
from tests.helpers import OWNER
from tests.services.test_journal import D0, board, path

SECRET = "s" * 40
FRIEND = {"client_code": "FRIEND2", "mpin": "2222", "totp": "654321", "api_key": "friendKey22"}


def test_journal_api(
    client: TestClient, session_factory: sessionmaker[Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("CRON_SECRET", SECRET)
    assert client.get("/api/journal").status_code == 401
    assert client.post("/api/cron/journal").status_code == 401
    client.post("/api/auth/login", json=OWNER)
    with session_factory() as db:
        candles.save(db, "2885", "1d", path(100, 1, 25, date(2025, 12, 26)))
        db.commit()
        board(db, D0, {"2885": 80})
    ran = client.post("/api/cron/journal", headers={"Authorization": f"Bearer {SECRET}"}).json()
    assert ran == {"day": D0.isoformat(), "added": 1, "filled": 1}
    rows = client.get("/api/journal").json()
    assert len(rows) == 1 and rows[0]["source"] == "system"
    assert rows[0]["strategy_names"] == ["RSI 30/70 reversal"] and rows[0]["entry_price"]
    assert rows[0]["bench"] == "NIFTY100" and rows[0]["rule_version"] == 2

    pick = {
        "symbol": "RELIANCE",
        "side": "bull",
        "sl_pct": "3",
        "reason": "Cup and handle",
    }
    res = client.post("/api/journal", json=pick)
    assert res.status_code == 201 and res.json()["source"] == "manual"
    assert res.json()["target_pct"] is None and res.json()["cap"] == "large"  # trailing exit
    assert client.post("/api/journal", json=pick).status_code == 409
    assert client.post("/api/journal", json=pick | {"symbol": "NIFTY50"}).status_code == 422
    assert client.post("/api/journal", json=pick | {"reason": ""}).status_code == 422
    rid = res.json()["id"]
    assert client.patch(f"/api/journal/{rid}", json={}).status_code in (
        404,
        405,
    )  # rows cannot change
    assert client.delete(f"/api/journal/{rid}").status_code in (404, 405)
    assert len(client.get("/api/journal").json()) == 2

    ch = client.post(
        "/api/journal/changes", json={"title": "Score v2", "before": "sum", "after": "net"}
    )
    assert ch.status_code == 201
    assert [c["title"] for c in client.get("/api/journal/changes").json()] == ["Score v2"]

    client.post(
        "/api/auth/login", json=FRIEND
    )  # the friend sees system rows, not the owner's picks
    theirs = client.get("/api/journal").json()
    assert [r["source"] for r in theirs] == ["system"]
    assert client.get("/api/journal/changes").json() == []
