from typing import Any

import pytest
from fastapi.testclient import TestClient

from backend.services import runs
from tests.conftest import FakeAngel
from tests.helpers import OWNER, trading_rows

FRIEND = {"client_code": "FRIEND2", "mpin": "2222", "totp": "654321", "api_key": "friendKey22"}


def login(client: TestClient, fake: FakeAngel, who: dict[str, str] = OWNER) -> None:
    fake.candles = trading_rows(300)
    assert client.post("/api/auth/login", json=who).status_code == 200


def run(client: TestClient, **body: Any) -> Any:
    base = {"symbol": "RELIANCE", "period": "max", "strategy_id": "ema-20-50-cross"}
    res = client.post("/api/backtests", json=base | body)
    assert res.status_code == 200, res.text
    return res.json()


def test_same_request_comes_from_the_cache(client: TestClient, fake_angel: FakeAngel) -> None:
    login(client, fake_angel)
    first = run(client)
    assert first["run_id"] and not first["cached"] and not first["saved"]
    calls = len(fake_angel.calls)
    again = run(client)
    assert again["cached"] and again["run_id"] == first["run_id"]
    assert again["summary"] == first["summary"] and len(fake_angel.calls) == calls
    other = run(client, capital="50000")
    assert other["run_id"] != first["run_id"] and not other["cached"]


def test_save_name_tag_list_open_delete(client: TestClient, fake_angel: FakeAngel) -> None:
    login(client, fake_angel)
    rid = run(client)["run_id"]
    assert client.get("/api/backtests/runs").json() == []  # nothing saved yet
    recent = client.get("/api/backtests/runs?saved=false").json()
    assert [r["id"] for r in recent] == [rid] and recent[0]["expires_at"]
    body = {
        "saved": True,
        "name": " My EMA ",
        "notes": "first try",
        "tags": ["Swing", "swing", "nifty,50"],
    }
    saved = client.patch(f"/api/backtests/runs/{rid}", json=body).json()
    assert saved["saved"] and saved["name"] == "My EMA" and saved["tags"] == ["swing", "nifty 50"]
    assert saved["expires_at"] is None
    listed = client.get("/api/backtests/runs").json()
    assert listed[0]["summary"]["trades"] >= 1 and listed[0]["strategy_name"]
    detail = client.get(f"/api/backtests/runs/{rid}").json()
    assert (
        detail["result"]["run_id"] == rid and detail["request"]["strategy_id"] == "ema-20-50-cross"
    )
    assert run(client)["saved"]  # the cache hit knows it is saved
    assert client.delete(f"/api/backtests/runs/{rid}").status_code == 204
    assert client.get(f"/api/backtests/runs/{rid}").status_code == 404


def test_runs_are_private(client: TestClient, fake_angel: FakeAngel) -> None:
    login(client, fake_angel)
    rid = run(client)["run_id"]
    login(client, fake_angel, FRIEND)
    assert client.get(f"/api/backtests/runs/{rid}").status_code == 404
    assert client.patch(f"/api/backtests/runs/{rid}", json={"saved": True}).status_code == 404
    assert client.delete(f"/api/backtests/runs/{rid}").status_code == 404
    assert client.get("/api/backtests/runs?saved=false").json() == []
    # the friend's identical request is their own run, not the owner's cache
    mine = run(client)
    assert mine["run_id"] != rid and not mine["cached"]


def test_saved_limit(
    client: TestClient, fake_angel: FakeAngel, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(runs, "MAX_SAVED", 1)
    login(client, fake_angel)
    a, b = run(client)["run_id"], run(client, capital="50000")["run_id"]
    assert client.patch(f"/api/backtests/runs/{a}", json={"saved": True}).status_code == 200
    res = client.patch(f"/api/backtests/runs/{b}", json={"saved": True})
    assert res.status_code == 409 and "200" not in res.text


def test_own_broker_profile(client: TestClient, fake_angel: FakeAngel) -> None:
    login(client, fake_angel)
    assert client.get("/api/backtests/broker-profile").json() is None
    no = client.post(
        "/api/backtests",
        json={"symbol": "RELIANCE", "strategy_id": "ema-20-50-cross", "broker": "my"},
    )
    assert no.status_code == 422
    plan = {"name": "My plan", "cnc": {"flat": "5"}, "mis": {"flat": "5"}, "dp_charge": "0"}
    saved = client.put("/api/backtests/broker-profile", json=plan).json()
    assert saved["id"] == "my" and saved["name"] == "My plan"
    assert client.get("/api/backtests/options").json()["my_broker"]["name"] == "My plan"
    used = run(client, broker="my")
    assert used["settings"]["broker"]["name"] == "My plan"
    scan = client.post(
        "/api/backtests/scan",
        json={
            "symbol": "RELIANCE",
            "period": "max",
            "strategy_ids": ["ema-20-50-cross"],
            "broker": "my",
        },
    )
    assert scan.status_code == 200
    login(client, fake_angel, FRIEND)
    assert client.get("/api/backtests/broker-profile").json() is None
    assert client.delete("/api/backtests/broker-profile").status_code == 204
