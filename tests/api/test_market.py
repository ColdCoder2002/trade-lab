from datetime import date

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker

from backend.services import delivery
from tests.conftest import FakeAngel

OWNER = {"client_code": "OWNER1", "mpin": "1111", "totp": "123456"}


@pytest.fixture
def logged_in(client: TestClient) -> TestClient:
    assert client.post("/api/auth/login", json=OWNER).status_code == 200
    return client


@pytest.mark.parametrize(
    "path",
    [
        "/api/search?q=rel",
        "/api/indices",
        "/api/instruments/RELIANCE",
        "/api/quotes?symbols=TCS",
        "/api/market/overview",
        "/api/indices/NIFTY50/members",
        "/api/delivery?symbol=RELIANCE",
    ],
)
def test_requires_login(client: TestClient, path: str) -> None:
    assert client.get(path).status_code == 401


def test_search_ranks_exact_and_prefix_first(logged_in: TestClient) -> None:
    res = logged_in.get("/api/search", params={"q": "tcs"}).json()
    assert res[0]["symbol"] == "TCS"
    by_name = logged_in.get("/api/search", params={"q": "state bank"}).json()
    assert [r["symbol"] for r in by_name] == ["SBIN"]
    assert logged_in.get("/api/search", params={"q": "  "}).json() == []
    # words in any order, each anywhere in the symbol or the name
    assert [
        r["symbol"] for r in logged_in.get("/api/search", params={"q": "bank state"}).json()
    ] == ["SBIN"]
    assert logged_in.get("/api/search", params={"q": "state xyz"}).json() == []


def test_search_escapes_nothing_dangerous(logged_in: TestClient) -> None:
    assert logged_in.get("/api/search", params={"q": "'; drop table users;--"}).json() == []


def test_instrument_detail(logged_in: TestClient) -> None:
    body = logged_in.get("/api/instruments/reliance").json()
    assert body["name"] == "Reliance Industries Ltd."
    assert body["indices"] == ["NIFTY50"]
    assert body["cached"] is False
    assert logged_in.get("/api/instruments/NOPE").status_code == 404


def test_indices_and_members(logged_in: TestClient) -> None:
    idx = {i["symbol"]: i for i in logged_in.get("/api/indices").json()}
    assert idx["NIFTY50"]["members"] == 2 and idx["BANKNIFTY"]["kind"] == "sector"
    members = logged_in.get("/api/indices/BANKNIFTY/members").json()
    assert [m["symbol"] for m in members] == ["SBIN"]
    assert logged_in.get("/api/indices/NOPE/members").status_code == 404


def test_quotes_batch(logged_in: TestClient, fake_angel: FakeAngel) -> None:
    fake_angel.quotes["11536"] = {"ltp": 99, "open": 100, "high": 101, "low": 98, "close": 100}
    body = logged_in.get("/api/quotes", params={"symbols": "RELIANCE,tcs,UNKNOWN,TCS"}).json()
    assert [q["symbol"] for q in body["quotes"]] == ["RELIANCE", "TCS"]
    tcs = body["quotes"][1]
    assert tcs["change"] == "-1" and tcs["change_pct"] == "-1.00"
    rel = body["quotes"][0]
    assert rel["ltp"] == "1450.5" and rel["change_pct"] == "1.43"
    assert (rel["token"], tcs["token"]) == ("2885", "11536")  # for live ticks in the browser
    assert body["time_ist"].endswith("+05:30")


def test_quotes_limits(logged_in: TestClient) -> None:
    many = ",".join(f"S{i}" for i in range(101))
    assert logged_in.get("/api/quotes", params={"symbols": many}).status_code == 422
    assert logged_in.get("/api/quotes", params={"symbols": " , "}).status_code == 422


def test_quotes_angel_busy_keeps_session(logged_in: TestClient, fake_angel: FakeAngel) -> None:
    fake_angel.busy = True
    res = logged_in.get("/api/quotes", params={"symbols": "RELIANCE"})
    assert res.status_code == 429 and res.json()["error"]["code"] == "angel_busy"
    fake_angel.busy = False
    assert logged_in.get("/api/auth/me").status_code == 200


def test_overview(logged_in: TestClient, fake_angel: FakeAngel) -> None:
    fake_angel.quotes["11536"] = {"ltp": 95, "open": 100, "high": 101, "low": 94, "close": 100}
    body = logged_in.get("/api/market/overview").json()
    assert {q["symbol"] for q in body["indices"]} == {"NIFTY50", "BANKNIFTY"}
    assert [q["symbol"] for q in body["gainers"]] == ["RELIANCE"]
    assert [q["symbol"] for q in body["losers"]] == ["TCS"]
    assert {c["symbol"]: c["industry"] for c in body["heatmap"]} == {
        "RELIANCE": "Oil Gas",
        "TCS": "IT",
    }


def test_overview_heatmap_weights(logged_in: TestClient) -> None:
    cells = logged_in.get("/api/market/overview").json()["heatmap"]
    # both are in the full Nifty 50 snapshot; RELIANCE (7.81) outweighs TCS (2.09)
    by = {c["symbol"]: c for c in cells}
    assert by["RELIANCE"]["approx"] is False and by["TCS"]["approx"] is False
    assert by["RELIANCE"]["weight"] > by["TCS"]["weight"]
    assert (by["RELIANCE"]["token"], by["TCS"]["token"]) == ("2885", "11536")
    assert by["RELIANCE"]["prev_close"]
    assert abs(sum(c["weight"] for c in cells) - 100) < 0.01
    assert cells == sorted(cells, key=lambda c: c["weight"], reverse=True)


def test_index_heatmap(logged_in: TestClient) -> None:
    body = logged_in.get("/api/indices/BANKNIFTY/heatmap").json()
    assert [c["symbol"] for c in body["cells"]] == ["SBIN"]
    assert body["cells"][0]["weight"] == 100 and body["cells"][0]["approx"] is True
    assert logged_in.get("/api/indices/NOPE/heatmap").status_code == 404


def test_delivery_series(logged_in: TestClient, session_factory: sessionmaker[Session]) -> None:
    empty = logged_in.get("/api/delivery", params={"symbol": "RELIANCE"}).json()
    assert empty == {"days": [], "qty": [], "pct": []}
    with session_factory() as db:
        pts = [
            delivery.Point(date(2026, 11, 26), 500, 6133),
            delivery.Point(date(2026, 11, 27), 9, 50),
        ]
        delivery.save(db, "NSE", {"RELIANCE": pts})
    body = logged_in.get("/api/delivery", params={"symbol": "reliance"}).json()
    assert body == {"days": ["2026-11-26", "2026-11-27"], "qty": [500, 9], "pct": [61.33, 0.5]}
    assert logged_in.get("/api/delivery", params={"symbol": "NOPE"}).status_code == 404
