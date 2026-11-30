"""Paper trading API: login required, orders, preview, cancel, exit, reset, reconciliation."""

import pytest
from fastapi.testclient import TestClient

from backend.services import paper
from tests.conftest import FakeAngel
from tests.helpers import OWNER
from tests.paper.helpers import at

SECRET = "s" * 40
FRIEND = {"client_code": "FRIEND2", "mpin": "2222", "totp": "654321", "api_key": "friendKey22"}


@pytest.fixture(autouse=True)
def _market_time(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(paper, "now_ts", lambda: at(10, 0))
    monkeypatch.setenv("CRON_SECRET", SECRET)


def test_needs_login(client: TestClient) -> None:
    assert client.post("/api/paper/sync").status_code == 401
    assert client.post("/api/paper/orders", json={}).status_code in (401, 422)
    assert client.get("/api/paper/trades").status_code == 401
    assert client.get("/api/paper/analysis").status_code == 401
    assert client.get("/api/paper/mtf/RELIANCE").status_code == 401


def test_order_flow(client: TestClient, fake_angel: FakeAngel) -> None:
    client.post("/api/auth/login", json=OWNER)
    snap = client.post("/api/paper/sync").json()
    assert snap["funds"]["available"] == "1000000.00" and snap["market_open"] is True

    body = {"symbol": "RELIANCE", "side": "buy", "product": "MIS", "kind": "MARKET", "qty": 10}
    pv = client.post("/api/paper/preview", json=body).json()
    assert pv["enough"] is True and pv["leverage"] == "5" and pv["margin"] == "2901.00"
    assert (
        client.post("/api/cron/mtf-margins", json={"day": "2026-01-05", "margins": {}}).status_code
        == 401
    )
    listed = client.post(
        "/api/cron/mtf-margins",
        json={"day": "2026-01-05", "margins": {"RELIANCE": "13.07", "NOSUCH": "20"}},
        headers={"Authorization": f"Bearer {SECRET}"},
    )
    assert listed.json() == {"stocks": 1}
    info = client.get("/api/paper/mtf/RELIANCE").json()
    assert info == {"eligible": True, "leverage": "4.00", "margin": "13.07", "day": "2026-01-05"}
    assert client.get("/api/paper/mtf/TCS").json()["eligible"] is False
    mtf = client.post("/api/paper/preview", json=body | {"product": "MTF"}).json()
    # Rs 14,505 of shares at 4x: 3,626.25 own, 10,878.75 funded, 0.041% a day = Rs 4.46.
    assert (mtf["leverage"], mtf["margin"], mtf["funded"], mtf["interest_day"]) == (
        "4",
        "3626.25",
        "10878.75",
        "4.46",
    )

    filled = client.post("/api/paper/orders", json=body | {"stop": "1400"}).json()
    assert filled["status"] == "FILLED" and filled["fill_price"] == "1451.23"  # 1450.50 + 0.05%

    limit = client.post(
        "/api/paper/orders", json=body | {"kind": "LIMIT", "price": "1300", "product": "CNC"}
    ).json()
    assert limit["status"] == "OPEN"
    changed = client.patch(f"/api/paper/orders/{limit['id']}", json={"price": "1310"}).json()
    assert changed["price"] == "1310.00"

    snap = client.post("/api/paper/sync").json()
    assert [(p["qty"], p["name"]) for p in snap["positions"]] == [(10, "Reliance Industries Ltd.")]
    assert any(o["role"] == "STOP" and o["status"] == "OPEN" for o in snap["orders"])
    assert snap["funds"]["blocked"] == "13100.00"
    # Today's delivery buys are not in the analysis yet (it runs as of the previous trading day).
    assert client.get("/api/paper/analysis").json()["as_of"] is None

    # the friend cannot touch the owner's order
    friend = TestClient(client.app, base_url="https://testserver")
    friend.post("/api/auth/login", json=FRIEND)
    assert friend.delete(f"/api/paper/orders/{limit['id']}").status_code == 404
    assert friend.post("/api/paper/sync").json()["orders"] == []

    assert client.delete(f"/api/paper/orders/{limit['id']}").json()["status"] == "CANCELLED"
    assert client.delete(f"/api/paper/orders/{limit['id']}").status_code == 400

    out = client.post("/api/paper/exit", json={"symbol": "RELIANCE", "product": "MIS"}).json()
    assert out["role"] == "EXIT" and out["status"] == "FILLED"
    trades = client.get("/api/paper/trades").json()
    assert len(trades) == 2 and {t["side"] for t in trades} == {"buy", "sell"}

    bad = client.post("/api/paper/orders", json=body | {"qty": 100000}).json()
    assert (
        bad["error"]["code"] == "order_rejected" and "Not enough funds" in bad["error"]["message"]
    )

    reset = client.post("/api/paper/reset").json()
    assert reset == {"opening": "1000000.00", "resets": 1}
    assert client.get("/api/paper/trades").json() == []


def test_reconcile_job(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    assert client.post("/api/cron/paper-reconcile").status_code == 401
    client.post("/api/auth/login", json=OWNER)
    client.post("/api/paper/sync")
    monkeypatch.setattr(paper, "now_ts", lambda: at(15, 45))
    ran = client.post(
        "/api/cron/paper-reconcile", headers={"Authorization": f"Bearer {SECRET}"}
    ).json()
    assert ran == {"users": 1, "synced": 1, "skipped": 0, "fills": 0, "failed": 0}


def test_charges_breakdown_matches_the_fill(client: TestClient) -> None:
    """Same sale as the hand-checked round trip: 100 x 110 delivery sell costs 47.98."""
    body = {"product": "CNC", "side": "sell", "qty": 100, "price": "110", "day": "2026-01-06"}
    assert client.post("/api/paper/charges", json=body).status_code == 401
    client.post("/api/auth/login", json=OWNER)
    out = client.post("/api/paper/charges", json=body).json()
    assert out["total"] == "47.98" and out["dp"] == "20.00" and out["stamp"] == "0.00"
    parts = ("brokerage", "stt", "exchange", "sebi", "stamp", "dp", "gst")
    assert sum(float(out[k]) for k in parts) == pytest.approx(47.98)
    buy = client.post("/api/paper/charges", json=body | {"side": "buy", "price": "100"}).json()
    assert buy["total"] == "24.17" and buy["dp"] == "0.00"
    bad = client.post("/api/paper/charges", json=body | {"qty": 0})
    assert bad.status_code == 422
