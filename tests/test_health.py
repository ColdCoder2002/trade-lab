import pytest
from fastapi.testclient import TestClient

from api.index import app
from backend.db import session as db

client = TestClient(app)


@pytest.fixture(autouse=True)
def _clear_engine_cache() -> None:
    db.get_engine.cache_clear()


def test_health_ok_without_db(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("DATABASE_URL", raising=False)
    res = client.get("/api/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["db"] == "not_configured"
    assert body["time_ist"].endswith("+05:30")


def test_health_db_error_does_not_leak(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DATABASE_URL", "postgresql://u:secretpw@127.0.0.1:1/x?connect_timeout=1")
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json()["db"] == "error"
    assert "secretpw" not in res.text


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("postgres://a@h/d", "postgresql+psycopg://a@h/d"),
        ("postgresql://a@h/d?sslmode=require", "postgresql+psycopg://a@h/d?sslmode=require"),
        ("postgresql+psycopg://a@h/d", "postgresql+psycopg://a@h/d"),
    ],
)
def test_sqlalchemy_url(raw: str, expected: str) -> None:
    assert db.sqlalchemy_url(raw) == expected
