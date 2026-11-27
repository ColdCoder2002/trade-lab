import time

from fastapi.testclient import TestClient

OWNER = {"client_code": "OWNER1", "mpin": "1111", "totp": "123456"}
FRIEND = {"client_code": "FRIEND2", "mpin": "2222", "totp": "654321", "api_key": "friendKey22"}


def add(client: TestClient, symbol: str) -> list[str]:
    res = client.post("/api/recent", json={"symbol": symbol})
    assert res.status_code == 200, res.text
    out: list[str] = res.json()
    return out


def test_requires_login(client: TestClient) -> None:
    assert client.get("/api/recent").status_code == 401
    assert client.post("/api/recent", json={"symbol": "TCS"}).status_code == 401


def test_newest_first_without_duplicates(client: TestClient) -> None:
    client.post("/api/auth/login", json=OWNER)
    add(client, "TCS")
    time.sleep(0.01)
    add(client, "reliance")
    time.sleep(0.01)
    assert add(client, "TCS") == ["TCS", "RELIANCE"]
    assert client.get("/api/recent").json() == ["TCS", "RELIANCE"]


def test_unknown_symbol(client: TestClient) -> None:
    client.post("/api/auth/login", json=OWNER)
    assert client.post("/api/recent", json={"symbol": "NOPE"}).status_code == 404


def test_per_user(client: TestClient) -> None:
    client.post("/api/auth/login", json=OWNER)
    add(client, "TCS")
    client.post("/api/auth/logout")
    client.post("/api/auth/login", json=FRIEND)
    assert client.get("/api/recent").json() == []
