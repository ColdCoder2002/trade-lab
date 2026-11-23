import base64
import json
from collections.abc import Callable, Iterator

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from api.index import app
from backend import auth, db
from backend.angel import AngelClient
from backend.models import Base

API_KEY = "test-api-key"
KEY_B64 = base64.b64encode(b"k" * 32).decode()


def make_jwt(exp: int) -> str:
    def part(d: dict[str, object]) -> str:
        return base64.urlsafe_b64encode(json.dumps(d).encode()).decode().rstrip("=")

    return f"{part({'alg': 'none'})}.{part({'exp': exp})}.sig"


@pytest.fixture(autouse=True)
def _env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ANGEL_API_KEY", API_KEY)
    monkeypatch.setenv("ALLOWED_CLIENT_CODES", "OWNER1, friend2")
    monkeypatch.setenv("SESSION_ENC_KEY", KEY_B64)
    db.get_engine.cache_clear()


@pytest.fixture
def session_factory() -> sessionmaker[Session]:
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(engine)
    return sessionmaker(engine, expire_on_commit=False)


# jwt -> (client_code, name); unknown jwt -> Angel error
Profiles = dict[str, tuple[str, str]]


@pytest.fixture
def profiles() -> Profiles:
    return {}


@pytest.fixture
def client(session_factory: sessionmaker[Session], profiles: Profiles) -> Iterator[TestClient]:
    def get_db() -> Iterator[Session]:
        with session_factory() as s:
            yield s

    def factory(api_key: str, jwt: str) -> AngelClient:
        def handler(req: httpx.Request) -> httpx.Response:
            assert req.headers["X-PrivateKey"] == API_KEY
            token = req.headers["Authorization"].removeprefix("Bearer ")
            if token not in profiles:
                return httpx.Response(200, json={"status": False, "errorcode": "AG8001"})
            code, name = profiles[token]
            return httpx.Response(
                200, json={"status": True, "data": {"clientcode": code, "name": name}}
            )

        http = httpx.Client(base_url="https://angel.test", transport=httpx.MockTransport(handler))
        return AngelClient(api_key, jwt, http=http, sleep=lambda _: None)

    def get_factory() -> Callable[[str, str], AngelClient]:
        return factory

    app.dependency_overrides[db.get_db] = get_db
    app.dependency_overrides[auth.get_angel_factory] = get_factory
    with TestClient(app, base_url="https://testserver") as c:
        yield c
    app.dependency_overrides.clear()
