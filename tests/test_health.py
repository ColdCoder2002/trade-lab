from fastapi.testclient import TestClient

from api.index import app

client = TestClient(app)


def test_health_ok() -> None:
    res = client.get("/api/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["time_ist"].endswith("+05:30")
