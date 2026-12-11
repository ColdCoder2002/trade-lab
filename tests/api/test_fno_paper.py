"""F&O paper API: login required, orders with exits, cancel, exit, stop fills on a later
sync, per-user isolation, reset rule, after-close reconciliation."""

from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from backend.fno.paper import service
from tests.conftest import FakeAngel
from tests.fno.helpers import chain
from tests.fno.paper.helpers import at

SECRET = "s" * 40
OWNER = {"client_code": "OWNER1", "mpin": "1111", "totp": "123456"}
FRIEND = {"client_code": "FRIEND2", "mpin": "2222", "totp": "654321", "api_key": "friendKey22"}
SOON = date.today() + timedelta(days=7)
NIFTY = "99926000"
CE = "1040"  # 26000 CE (tokens 1000.., CE even, PE odd, 50-point strikes from 25000)
AUTH = {"Authorization": f"Bearer {SECRET}"}


def depth(bid: float, ask: float, qty: int = 1000) -> dict[str, object]:
    return {
        "buy": [{"price": bid, "quantity": qty, "orders": 5}],
        "sell": [{"price": ask, "quantity": qty, "orders": 5}],
    }


@pytest.fixture(autouse=True)
def _market_time(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(service, "now_ts", lambda: at(10, 0))
    monkeypatch.setenv("CRON_SECRET", SECRET)


@pytest.fixture
def ready(client: TestClient, fake_angel: FakeAngel) -> TestClient:
    rows = chain(SOON, range(25000, 27050, 50), 1000)
    assert (
        client.post("/api/cron/fno/contracts", json={"rows": rows}, headers=AUTH).status_code == 200
    )
    fake_angel.quotes[NIFTY] = {"ltp": 26010, "close": 25900}
    fake_angel.quotes[CE] = {"ltp": 100, "close": 90, "depth": depth(99.5, 100.5)}
    fake_angel.quotes["1041"] = {"ltp": 90, "close": 95, "depth": depth(89.5, 90.5)}
    client.post("/api/auth/login", json=OWNER)
    return client


BUY = {"token": CE, "side": "buy", "product": "MIS", "kind": "MARKET", "lots": 1}


def test_needs_login(client: TestClient) -> None:
    assert client.post("/api/fno/paper/sync").status_code == 401
    assert client.post("/api/fno/paper/orders", json=BUY).status_code == 401
    assert client.post("/api/fno/paper/reset").status_code == 401


def test_order_flow(
    ready: TestClient, fake_angel: FakeAngel, monkeypatch: pytest.MonkeyPatch
) -> None:
    snap = ready.post("/api/fno/paper/sync").json()
    assert snap["wallet"]["cash"] == "500000.00" and snap["market_open"] is True

    placed = ready.post("/api/fno/paper/orders", json=BUY | {"stop": "80", "target": "130"}).json()
    assert placed["order"]["status"] == "FILLED" and placed["order"]["fill_price"] == "100.50"
    pos = placed["snapshot"]["positions"][0]
    assert (pos["qty"], pos["avg"], pos["stop"], pos["target"]) == (65, "100.50", "80.00", "130.00")
    assert placed["snapshot"]["marks"][0]["side"] == "buy"

    limit = ready.post("/api/fno/paper/orders", json=BUY | {"kind": "LIMIT", "price": "60"}).json()
    assert limit["order"]["status"] == "OPEN"
    assert limit["snapshot"]["wallet"]["blocked"] == "3900.00"

    # the friend cannot see or touch the owner's orders
    friend = TestClient(ready.app, base_url="https://testserver")
    friend.post("/api/auth/login", json=FRIEND)
    assert friend.delete(f"/api/fno/paper/orders/{limit['order']['id']}").status_code == 404
    assert friend.post("/api/fno/paper/sync").json()["orders"] == []

    gone = ready.delete(f"/api/fno/paper/orders/{limit['order']['id']}").json()
    assert all(o["status"] != "OPEN" or o["role"] != "ENTRY" for o in gone["orders"])

    # later the price falls through the stop: the next sync fills it from the bids
    fake_angel.quotes[CE] = {"ltp": 79, "close": 90, "depth": depth(78.5, 79.5)}
    monkeypatch.setattr(service, "now_ts", lambda: at(10, 0, s=30))
    snap = ready.post("/api/fno/paper/sync").json()
    stop = next(o for o in snap["orders"] if o["role"] == "STOP")
    assert stop["status"] == "FILLED" and stop["fill_price"] == "78.50"
    assert (
        snap["today"]["trades"] == 1 and snap["today"]["wins"] == 0 and snap["today"]["stops"] == 1
    )
    assert snap["positions"][0]["qty"] == 0

    again = ready.post("/api/fno/paper/orders", json=BUY).json()
    out = ready.post("/api/fno/paper/exit", json={"token": CE, "product": "MIS"}).json()
    assert again["order"]["status"] == "FILLED"
    assert out["order"]["role"] == "EXIT" and out["order"]["fill_price"] == "78.50"


def test_checks(ready: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    def rejected(body: dict[str, object]) -> str:
        res = ready.post("/api/fno/paper/orders", json=BUY | body).json()
        return str(res["error"]["message"])

    assert "Stop loss must be below" in rejected({"stop": "120"})
    assert "needs a stop loss" in rejected({"trail": "5"})
    assert "Not enough funds" in rejected({"side": "sell", "lots": 100})
    assert "not available" in rejected({"token": "999999"})
    monkeypatch.setattr(service, "now_ts", lambda: at(15, 20))
    assert "Intraday orders close at 15:15" in rejected({})


def test_reset_only_when_the_cash_cannot_buy_a_lot(ready: TestClient) -> None:
    res = ready.post("/api/fno/paper/reset").json()
    assert res["error"]["code"] == "reset_not_allowed"


def test_reconcile_job(ready: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    assert ready.post("/api/cron/fno-paper-reconcile").status_code == 401
    ready.post("/api/fno/paper/orders", json=BUY)
    monkeypatch.setattr(service, "now_ts", lambda: at(15, 45))
    ran = ready.post("/api/cron/fno-paper-reconcile", headers=AUTH).json()
    # the intraday position was squared off at 15:15
    assert ran == {"users": 1, "synced": 1, "skipped": 0, "fills": 1, "failed": 0}
