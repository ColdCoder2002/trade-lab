import base64
import json
from datetime import UTC, datetime

import pytest
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from fastapi.testclient import TestClient

from tests.conftest import API_KEY

TICKET = "/api/live/ticket"
RELAY_KEY = bytes(range(32))
URL = "wss://trade-lab-live.example.workers.dev/ws"
OWNER = {"client_code": "OWNER1", "mpin": "1111", "totp": "123456"}
FRIEND = {"client_code": "FRIEND2", "mpin": "2222", "totp": "654321", "api_key": "friendKey22"}


@pytest.fixture(autouse=True)
def _relay(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("RELAY_KEY", base64.b64encode(RELAY_KEY).decode())
    monkeypatch.setenv("RELAY_URL", URL)


def opened(ticket: str) -> dict[str, object]:
    blob = base64.urlsafe_b64decode(ticket + "=" * (-len(ticket) % 4))
    plain = AESGCM(RELAY_KEY).decrypt(blob[:12], blob[12:], b"tl-relay-v1")
    data: dict[str, object] = json.loads(plain)
    return data


def test_ticket_needs_login(client: TestClient) -> None:
    assert client.post(TICKET).status_code == 401


def test_ticket_carries_the_users_own_tokens_sealed(client: TestClient) -> None:
    client.post("/api/auth/login", json=OWNER)
    res = client.post(TICKET)
    assert res.status_code == 200
    assert res.headers["cache-control"] == "no-store"
    body = res.json()
    assert body["url"] == URL
    # nothing readable in the response itself
    assert "feed-1" not in res.text and API_KEY not in res.text
    data = opened(body["ticket"])
    assert data["c"] == "OWNER1"
    assert data["k"] == API_KEY
    assert data["f"] == "feed-1"
    assert str(data["j"]).count(".") == 2 and not str(data["j"]).startswith("Bearer")
    left = int(str(data["e"])) - datetime.now(UTC).timestamp()
    assert 0 < left <= 60


def test_friend_ticket_uses_friend_key_and_id(client: TestClient) -> None:
    client.post("/api/auth/login", json=OWNER)
    owner = opened(client.post(TICKET).json()["ticket"])
    client.post("/api/auth/logout")
    assert client.post("/api/auth/login", json=FRIEND).status_code == 200
    friend = opened(client.post(TICKET).json()["ticket"])
    assert friend["c"] == "FRIEND2"
    assert friend["k"] == "friendKey22"
    assert friend["u"] != owner["u"]
    assert friend["j"] != owner["j"]


def test_ticket_is_503_without_relay_setup(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("RELAY_KEY")
    client.post("/api/auth/login", json=OWNER)
    res = client.post(TICKET)
    assert res.status_code == 503
    assert res.json()["error"]["code"] == "not_configured"


def test_ticket_cannot_be_opened_with_another_key(client: TestClient) -> None:
    client.post("/api/auth/login", json=OWNER)
    ticket = client.post(TICKET).json()["ticket"]
    blob = base64.urlsafe_b64decode(ticket + "=" * (-len(ticket) % 4))
    with pytest.raises(Exception):  # noqa: B017
        AESGCM(bytes(32)).decrypt(blob[:12], blob[12:], b"tl-relay-v1")
