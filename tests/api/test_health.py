from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from api.index import app
from backend import main
from backend.db import session as db
from backend.db.models import ApiUsage, Base
from backend.services import usage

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


def test_postgres_engine_skips_prepared_statements(monkeypatch: pytest.MonkeyPatch) -> None:
    # Supabase's transaction pooler can't keep prepared statements between calls
    seen: dict[str, object] = {}
    monkeypatch.setattr(db, "create_engine", lambda url, **kw: seen.update(url=url, **kw))
    monkeypatch.setenv("DATABASE_URL", "postgresql://u:p@host:6543/postgres")
    db.get_engine.cache_clear()
    db.get_engine()
    assert seen["url"] == "postgresql+psycopg://u:p@host:6543/postgres"
    assert seen["connect_args"] == {"prepare_threshold": None}


def test_meter_counts_calls_and_writes_them(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    url = f"sqlite:///{tmp_path / 'u.db'}"
    monkeypatch.setenv("DATABASE_URL", url)
    db.get_engine.cache_clear()
    engine = db.get_engine()
    assert engine is not None
    Base.metadata.create_all(engine)
    app = FastAPI()
    meter = usage.Meter()
    main.install_meter(app, meter)
    app.get("/x")(lambda: {"ok": True})
    with TestClient(app) as c:
        c.get("/x")
        assert meter.calls == 1
        meter._last -= usage.FLUSH_EVERY_S
        c.get("/x")
    assert meter.calls == 0
    with Session(engine) as s:
        assert s.scalars(select(ApiUsage.calls)).all() == [2]
