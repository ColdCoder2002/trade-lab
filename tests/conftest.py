import base64
import json
import time
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from api.index import app
from backend.api import deps
from backend.db import session as db
from backend.db.models import Base
from backend.integrations import angel
from backend.integrations.angel import AngelClient

API_KEY = "test-api-key"  # the owner's key (env, moved to the DB on first login)
FRIEND_KEY = "friendKey22"
KEY_B64 = base64.b64encode(b"k" * 32).decode()


def make_jwt(exp: int, sub: str = "u") -> str:
    def part(d: dict[str, object]) -> str:
        return base64.urlsafe_b64encode(json.dumps(d).encode()).decode().rstrip("=")

    return f"{part({'alg': 'none'})}.{part({'exp': exp, 'sub': sub})}.sig"


@dataclass
class FakeAngel:
    """Angel accounts: client_code -> (mpin, totp, name)."""

    accounts: dict[str, tuple[str, str, str]] = field(default_factory=dict)
    calls: list[httpx.Request] = field(default_factory=list)
    # each account's own SmartAPI key
    keys: dict[str, str] = field(
        default_factory=lambda: {
            "OWNER1": API_KEY,
            "FRIEND2": FRIEND_KEY,
            "STRANGER9": "strangerK9",
        }
    )
    down: bool = False
    busy: bool = False  # answer every call with AB1021 "Too many requests"
    busy_candles: bool = False  # the same, for getCandleData only
    # rows returned by getCandleData, filtered by the requested date range;
    # by_series[(token, angel_interval)] wins over the shared `candles` list
    candles: list[list[object]] = field(default_factory=list)
    by_series: dict[tuple[str, str], list[list[object]]] = field(default_factory=dict)
    quotes: dict[str, dict[str, object]] = field(default_factory=dict)
    # getOIData rows [timestamp, oi] per (token, angel_interval)
    oi: dict[tuple[str, str], list[tuple[str, int]]] = field(default_factory=dict)
    reject_candles: bool = False
    # Angel logs the user in but refuses their key for market data ("Invalid API Key")
    key_refused_for_data: bool = False
    quote: dict[str, object] = field(
        default_factory=lambda: {
            "ltp": 1450.5,
            "open": 1440,
            "high": 1455.25,
            "low": 1438.1,
            "close": 1430,
        }
    )

    def handler(self, req: httpx.Request) -> httpx.Response:
        self.calls.append(req)
        # login rejects an unknown key like Angel does; every other call must carry the key
        # of the account whose session it uses (never another user's key)
        if req.url.path != angel.LOGIN:
            token = req.headers["Authorization"].removeprefix("Bearer ")
            parts = token.split(".")
            sub = ""
            if len(parts) == 3:  # service tests use a plain "jwt" string
                pad = parts[1] + "=" * (-len(parts[1]) % 4)
                sub = json.loads(base64.urlsafe_b64decode(pad))["sub"]
            if sub in self.keys:
                assert req.headers["X-PrivateKey"] == self.keys[sub], "another user's API key"
            else:
                assert req.headers["X-PrivateKey"] in self.keys.values()
        if self.down:
            return httpx.Response(503)
        if self.busy or (self.busy_candles and req.url.path == angel.CANDLES):
            return httpx.Response(
                200, json={"status": False, "errorcode": "AB1021", "message": "Too many requests"}
            )
        if req.url.path == angel.LOGIN:
            body = json.loads(req.content)
            acc = self.accounts.get(body["clientcode"])
            if req.headers["X-PrivateKey"] != self.keys.get(body["clientcode"]):
                return httpx.Response(200, json={"status": False, "errorcode": "AG8004"})
            if acc is None or (body["password"], body["totp"]) != acc[:2]:
                return httpx.Response(200, json={"status": False, "errorcode": "AB1050"})
            jwt = make_jwt(int(time.time()) + 3600, body["clientcode"])
            data = {"jwtToken": f"Bearer {jwt}", "refreshToken": "ref-1", "feedToken": "feed-1"}
            return httpx.Response(200, json={"status": True, "data": data})
        if self.key_refused_for_data and req.url.path not in (angel.LOGIN, angel.PROFILE):
            return httpx.Response(200, json={"status": False, "message": "Invalid API Key"})
        if req.url.path == angel.PROFILE:
            token = req.headers["Authorization"].removeprefix("Bearer ")
            payload = token.split(".")[1]
            payload += "=" * (-len(payload) % 4)
            code = json.loads(base64.urlsafe_b64decode(payload))["sub"]
            name = self.accounts[code][2]
            return httpx.Response(
                200, json={"status": True, "data": {"clientcode": code, "name": name}}
            )
        if req.url.path == angel.CANDLES:
            assert req.headers["Authorization"].startswith("Bearer ")
            if self.reject_candles:
                return httpx.Response(200, json={"status": False, "errorcode": "AG8001"})
            body = json.loads(req.content)
            # Like Angel: compare full timestamps; daily candles are stamped 00:00 IST.
            start = body["fromdate"].replace(" ", "T")
            end = body["todate"].replace(" ", "T")
            source = self.by_series.get((body["symboltoken"], body["interval"]), self.candles)
            rows = [r for r in source if start <= str(r[0])[:16] <= end]
            return httpx.Response(200, json={"status": True, "data": rows})
        if req.url.path == angel.OI:
            body = json.loads(req.content)
            start = body["fromdate"].replace(" ", "T")
            end = body["todate"].replace(" ", "T")
            pts = self.oi.get((body["symboltoken"], body["interval"]), [])
            oi_rows = [{"time": t, "oi": v} for t, v in pts if start <= t[:16] <= end]
            return httpx.Response(200, json={"status": True, "data": oi_rows})
        if req.url.path == angel.QUOTE:
            assert req.headers["Authorization"].startswith("Bearer ")
            body = json.loads(req.content)
            assert body["mode"] in ("OHLC", "FULL")
            if self.reject_candles:
                return httpx.Response(200, json={"status": False, "errorcode": "AG8001"})
            pairs = [(ex, t) for ex, ts in body["exchangeTokens"].items() for t in ts]
            assert len(pairs) <= 50
            fetched = [
                {"exchange": ex, "symbolToken": t, **self.quotes.get(t, self.quote)}
                for ex, t in pairs
            ]
            qdata = {"fetched": fetched, "unfetched": []}
            return httpx.Response(200, json={"status": True, "data": qdata})
        return httpx.Response(404)


@pytest.fixture(autouse=True)
def _env(monkeypatch: pytest.MonkeyPatch) -> None:
    from backend.api.routes import patterns as patterns_route
    from backend.fno.data import store as fno_store
    from backend.fno.paper import service as fno_paper
    from backend.services import candles as candles_svc
    from backend.services import instruments as instruments_svc
    from backend.services import movers as movers_svc
    from backend.services import mtf as mtf_svc
    from backend.services import pattern_scan as scan_svc

    fno_store.clear_cache()
    fno_paper.forget_fills()
    candles_svc.forget_memory()
    mtf_svc._MEMO.clear()
    scan_svc.forget_tails()
    patterns_route._DAILY.clear()
    movers_svc._MEMBERS.clear()
    instruments_svc.forget()
    monkeypatch.setenv("ANGEL_API_KEY", API_KEY)
    monkeypatch.setenv("ALLOWED_CLIENT_CODES", "OWNER1, friend2")
    monkeypatch.setenv("SESSION_ENC_KEY", KEY_B64)
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("DATABASE_URL_UNPOOLED", raising=False)
    db.get_engine.cache_clear()


@pytest.fixture
def session_factory() -> sessionmaker[Session]:
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(engine)
    return sessionmaker(engine, expire_on_commit=False)


@pytest.fixture
def fake_angel() -> FakeAngel:
    return FakeAngel(
        accounts={
            "OWNER1": ("1111", "123456", "Owner"),
            "FRIEND2": ("2222", "654321", "Friend"),
            "STRANGER9": ("9999", "000000", "Someone"),
        }
    )


@pytest.fixture
def client(session_factory: sessionmaker[Session], fake_angel: FakeAngel) -> Iterator[TestClient]:
    def get_db() -> Iterator[Session]:
        with session_factory() as s:
            yield s

    def factory(api_key: str, jwt: str = "") -> AngelClient:
        http = httpx.Client(
            base_url="https://angel.test", transport=httpx.MockTransport(fake_angel.handler)
        )
        return AngelClient(api_key, jwt, http=http, sleep=lambda _: None)

    def get_factory() -> Callable[[str, str], AngelClient]:
        return factory

    seed_instruments(session_factory)
    app.dependency_overrides[db.get_db] = get_db
    app.dependency_overrides[deps.get_angel_factory] = get_factory
    with TestClient(app, base_url="https://testserver") as c:
        yield c
    app.dependency_overrides.clear()


def seed_instruments(factory: sessionmaker[Session]) -> None:
    """A tiny instrument master: 3 stocks, 2 indices, Nifty 50 = RELIANCE + TCS."""
    from backend.services import instruments

    items = [
        instruments.MasterItem("2885", "RELIANCE", "Reliance Industries Ltd.", "EQ", "Oil Gas"),
        instruments.MasterItem("11536", "TCS", "Tata Consultancy Services Ltd.", "EQ", "IT"),
        instruments.MasterItem("3045", "SBIN", "State Bank of India", "EQ", "Financial Services"),
        instruments.MasterItem("99926000", "NIFTY50", "Nifty 50", "INDEX"),
        instruments.MasterItem("99926009", "BANKNIFTY", "Nifty Bank", "INDEX"),
    ]
    with factory() as s:
        instruments.replace_master(
            s, items, {"NIFTY50": ["RELIANCE", "TCS"], "BANKNIFTY": ["SBIN"]}
        )
