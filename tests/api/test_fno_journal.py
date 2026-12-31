"""F&O paper history: funds (Rs 10 lakh, 5 locked), P&L per day, capital rules, journal notes;
each user sees only their own."""

import pytest
from fastapi.testclient import TestClient

from backend.fno.paper import service
from tests.api.test_fno_paper import BUY, CE, FRIEND, depth
from tests.api.test_fno_paper import _market_time as _market_time
from tests.api.test_fno_paper import ready as ready
from tests.conftest import FakeAngel
from tests.fno.paper.helpers import at


def test_needs_login(client: TestClient) -> None:
    assert client.get("/api/fno/paper/summary").status_code == 401
    assert client.get("/api/fno/paper/journal").status_code == 401
    assert client.put("/api/fno/paper/journal/1", json={"why": "x"}).status_code == 401


def test_fresh_wallet(ready: TestClient) -> None:
    s = ready.get("/api/fno/paper/summary").json()
    f = s["funds"]
    assert (f["total"], f["locked"], f["capital"]) == ("1000000.00", "0.00", "1000000.00")
    assert f["available"] == "1000000.00" and s["days"] == [] and s["totals"]["trades"] == 0
    assert s["rules"]["blocked"] is None and s["rules"]["risk_rs"] == "10000"


def test_a_losing_trade_shows_on_the_day_and_in_the_journal(
    ready: TestClient, fake_angel: FakeAngel, monkeypatch: pytest.MonkeyPatch
) -> None:
    ready.post("/api/fno/paper/orders", json=BUY | {"stop": "80"})
    fake_angel.quotes[CE] = {"ltp": 79, "close": 90, "depth": depth(78.5, 79.5)}
    monkeypatch.setattr(service, "now_ts", lambda: at(10, 5))
    ready.post("/api/fno/paper/sync")

    s = ready.get("/api/fno/paper/summary").json()
    [day] = s["days"]
    assert day["day"] == "2026-01-05" and day["trades"] == 1 and day["wins"] == 0
    # (78.50 - 100.50) * 65 = -1430, then charges
    assert -1500 < float(day["net"]) < -1430
    assert s["totals"]["net"] == day["net"] and s["totals"]["red_days"] == 1
    assert s["rules"]["blocked"] is None and s["rules"]["stops_in_a_row"] == 1

    [trip] = ready.get("/api/fno/paper/journal").json()["trips"]
    assert trip["closed_by"] == "STOP" and trip["lots"] == 1 and trip["note"] is None
    saved = ready.put(
        f"/api/fno/paper/journal/{trip['order_id']}",
        json={"why": "  ORB breakout  ", "review": "Entered late"},
    ).json()
    assert saved == {"why": "ORB breakout", "review": "Entered late"}
    [again] = ready.get("/api/fno/paper/journal").json()["trips"]
    assert again["note"]["why"] == "ORB breakout"

    # the friend sees nothing of it and cannot write on it
    friend = TestClient(ready.app, base_url="https://testserver")
    friend.post("/api/auth/login", json=FRIEND)
    assert friend.get("/api/fno/paper/journal").json()["trips"] == []
    assert friend.get("/api/fno/paper/summary").json()["days"] == []
    res = friend.put(f"/api/fno/paper/journal/{trip['order_id']}", json={"why": "x"})
    assert res.status_code == 404


def test_keep_trading_after_three_stop_losses(
    ready: TestClient, fake_angel: FakeAngel, monkeypatch: pytest.MonkeyPatch
) -> None:
    url = "/api/fno/paper/keep-trading"
    assert TestClient(ready.app).put(url, json={"on": True}).status_code == 401

    def clock(minute: int) -> None:
        monkeypatch.setattr(service, "now_ts", lambda: at(10, minute))

    full = fake_angel.quotes[CE]
    for n in range(3):
        fake_angel.quotes[CE] = full
        clock(10 * n)
        assert ready.post("/api/fno/paper/orders", json=BUY | {"stop": "80"}).status_code == 200
        fake_angel.quotes[CE] = {"ltp": 79, "close": 90, "depth": depth(78.5, 79.5)}
        clock(10 * n + 5)
        ready.post("/api/fno/paper/sync")
    fake_angel.quotes[CE] = full
    clock(40)
    rules = ready.get("/api/fno/paper/summary").json()["rules"]
    assert rules["stops_in_a_row"] == 3 and rules["stops_block"] and not rules["keep_trading"]
    res = ready.post("/api/fno/paper/orders", json=BUY)
    assert res.status_code == 400 and "3 stop-losses" in res.json()["error"]["message"]

    on = ready.put(url, json={"on": True}).json()
    assert on["blocked"] is None and on["keep_trading"] and on["stops_in_a_row"] == 3
    # only the user's own wallet changed
    friend = TestClient(ready.app, base_url="https://testserver")
    friend.post("/api/auth/login", json=FRIEND)
    assert friend.get("/api/fno/paper/summary").json()["rules"]["keep_trading"] is False
    assert ready.post("/api/fno/paper/orders", json=BUY).status_code == 200

    off = ready.put(url, json={"on": False}).json()
    assert off["stops_block"] and not off["keep_trading"]
