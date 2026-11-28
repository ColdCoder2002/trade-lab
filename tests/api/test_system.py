from fastapi.testclient import TestClient

from tests.helpers import OWNER


def test_status_needs_login(client: TestClient) -> None:
    assert client.get("/api/system/status").status_code == 401


def test_status(client: TestClient) -> None:
    client.post("/api/auth/login", json=OWNER)
    res = client.get("/api/system/status")
    assert res.status_code == 200
    body = res.json()
    assert body["limit_mb"] == 500 and body["keep_free_mb"] == 100 and body["ok"]
    names = [a["name"] for a in body["areas"]]
    assert names[:2] == ["preload_candles", "cached_candles"]
    assert sum(a["budget_mb"] for a in body["areas"]) == 400
    datasets = {d["name"] for d in body["datasets"]}
    assert {"Holiday calendar", "Nifty 50 weights", "Instrument master"} <= datasets
    verified = {v["key"]: v for v in body["verified"]}
    broker = verified["broker_charges"]
    assert broker["max_age_days"] == 30 and broker["days"] >= 0
    assert broker["due"] == (broker["days"] > 30)
