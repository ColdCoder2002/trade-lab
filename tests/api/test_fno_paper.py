"""F&O paper API: login required, orders with exits, cancel, exit, stop fills on a later
sync, per-user isolation, reset rule, after-close reconciliation."""

import copy
from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from backend.fno.paper import service
from backend.services import append_only
from tests.conftest import FakeAngel
from tests.fno.helpers import chain
from tests.fno.paper.helpers import DAY, at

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


def test_order_flow(
    ready: TestClient, fake_angel: FakeAngel, monkeypatch: pytest.MonkeyPatch
) -> None:
    snap = ready.post("/api/fno/paper/sync").json()
    assert snap["wallet"]["cash"] == "1000000.00" and snap["market_open"] is True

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

    # right after a stop-loss: 15 minutes' cool-off (capital rules)
    cool = ready.post("/api/fno/paper/orders", json=BUY).json()
    assert "Cooling off" in cool["error"]["message"]
    monkeypatch.setattr(service, "now_ts", lambda: at(10, 16))
    again = ready.post("/api/fno/paper/orders", json=BUY).json()
    out = ready.post("/api/fno/paper/exit", json={"token": CE, "product": "MIS"}).json()
    assert again["order"]["status"] == "FILLED"
    assert out["order"]["role"] == "EXIT" and out["order"]["fill_price"] == "78.50"


def test_angel_busy_still_shows_orders_and_positions(
    ready: TestClient, fake_angel: FakeAngel, monkeypatch: pytest.MonkeyPatch
) -> None:
    ready.post("/api/fno/paper/orders", json=BUY | {"stop": "80"})
    fake_angel.busy = True
    monkeypatch.setattr(service, "now_ts", lambda: at(10, 5))
    r = ready.post("/api/fno/paper/sync")
    assert r.status_code == 200
    snap = r.json()
    assert snap["positions"][0]["qty"] == 65 and snap["positions"][0]["ltp"] is None
    assert any(o["role"] == "STOP" and o["status"] == "OPEN" for o in snap["orders"])


def test_angel_busy_for_candles_still_fills_from_the_live_quote(
    ready: TestClient, fake_angel: FakeAngel, monkeypatch: pytest.MonkeyPatch
) -> None:
    ready.post("/api/fno/paper/orders", json=BUY | {"stop": "80"})
    fake_angel.busy_candles = True
    fake_angel.quotes[CE] = {"ltp": 79, "close": 90, "depth": depth(78.5, 79.5)}
    monkeypatch.setattr(service, "now_ts", lambda: at(10, 5))
    snap = ready.post("/api/fno/paper/sync").json()
    stop = next(o for o in snap["orders"] if o["role"] == "STOP")
    assert stop["status"] == "FILLED" and stop["fill_price"] == "78.50"
    # an exit is not refused either
    monkeypatch.setattr(service, "now_ts", lambda: at(10, 21))
    ready.post("/api/fno/paper/orders", json=BUY)
    out = ready.post("/api/fno/paper/exit", json={"token": CE, "product": "MIS"})
    assert out.status_code == 200 and out.json()["order"]["role"] == "EXIT"


def test_second_exit_tap_is_refused(ready: TestClient) -> None:
    """A double tap on Exit (owner 2026-12-11) must not sell twice and buy back."""
    ready.post("/api/fno/paper/orders", json=BUY)
    first = ready.post("/api/fno/paper/exit", json={"token": CE, "product": "MIS"})
    second = ready.post("/api/fno/paper/exit", json={"token": CE, "product": "MIS"})
    assert first.json()["order"]["status"] == "FILLED"
    assert second.status_code == 400
    assert "No open position" in second.json()["error"]["message"]
    snap = ready.post("/api/fno/paper/sync").json()
    assert [o["side"] for o in snap["orders"] if o["status"] == "FILLED"] == ["sell", "buy"]
    assert snap["positions"][0]["qty"] == 0


def test_trade_details(
    ready: TestClient, fake_angel: FakeAngel, monkeypatch: pytest.MonkeyPatch
) -> None:
    ready.post("/api/fno/paper/orders", json=BUY | {"stop": "80", "target": "130"})
    fake_angel.quotes[CE] = {"ltp": 79, "close": 90, "depth": depth(78.5, 79.5)}
    monkeypatch.setattr(service, "now_ts", lambda: at(10, 0, s=30))
    ready.post("/api/fno/paper/sync")  # the stop fills at 78.50

    res = ready.get("/api/fno/paper/trades", params={"contract": CE, "product": "MIS"}).json()
    (trip,) = res["trips"]
    assert (trip["direction"], trip["qty"], trip["avg_entry"], trip["avg_exit"]) == (
        "long",
        65,
        "100.50",
        "78.50",
    )
    assert (trip["closed_by"], trip["trailed"], trip["stop"], trip["target"]) == (
        "STOP",
        False,
        "80.00",
        "130.00",
    )
    assert trip["gross"] == "-1430.00"
    parts = trip["charges_detail"]
    assert parts["brokerage"] == "40.00" and float(parts["stt"]) > 0
    assert float(trip["net"]) == pytest.approx(-1430 - float(trip["charges"]))
    assert [f["role"] for f in trip["fills"]] == ["ENTRY", "STOP"]

    friend = TestClient(ready.app, base_url="https://testserver")
    friend.post("/api/auth/login", json=FRIEND)
    assert (
        friend.get("/api/fno/paper/trades", params={"contract": CE, "product": "MIS"}).status_code
        == 404
    )
    assert (
        ready.get(
            "/api/fno/paper/trades", params={"contract": "1; x", "product": "MIS"}
        ).status_code
        == 422
    )


def test_set_change_and_remove_exits(
    ready: TestClient, fake_angel: FakeAngel, monkeypatch: pytest.MonkeyPatch
) -> None:
    ready.post("/api/fno/paper/orders", json=BUY)  # no exits yet
    exits = {"token": CE, "product": "MIS"}

    bad = ready.post("/api/fno/paper/exits", json=exits | {"stop": "120"}).json()
    assert "Stop loss must be below the current price" in bad["error"]["message"]

    snap = ready.post("/api/fno/paper/exits", json=exits | {"stop": "80", "target": "130"}).json()
    pos = snap["positions"][0]
    assert (pos["stop"], pos["target"]) == ("80.00", "130.00")

    snap = ready.post("/api/fno/paper/exits", json=exits | {"stop": "90", "trail": "5"}).json()
    pos = snap["positions"][0]
    # a trailing stop at once moves up to the best price (100) minus its step
    assert (pos["stop"], pos["target"], pos["trail"]) == ("95.00", None, "5.00")
    live = [o for o in snap["orders"] if o["role"] in ("STOP", "TARGET") and o["status"] == "OPEN"]
    assert len(live) == 1  # the old stop and target were replaced

    fake_angel.quotes[CE] = {"ltp": 89, "close": 90, "depth": depth(88.5, 89.5)}
    monkeypatch.setattr(service, "now_ts", lambda: at(10, 0, s=30))
    snap = ready.post("/api/fno/paper/sync").json()
    assert snap["positions"][0]["qty"] == 0
    none = ready.post("/api/fno/paper/exits", json=exits | {"stop": "50"}).json()
    assert "No open position" in none["error"]["message"]


def test_hold_an_intraday_position_overnight(
    ready: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    url = "/api/fno/paper/convert"
    assert (
        "No open intraday position"
        in ready.post(url, json={"token": CE}).json()["error"]["message"]
    )
    before = ready.post("/api/fno/paper/orders", json=BUY | {"stop": "80", "target": "130"}).json()

    snap = ready.post(url, json={"token": CE}).json()
    pos = snap["positions"][0]
    assert (pos["product"], pos["qty"], pos["avg"]) == ("NRML", 65, "100.50")
    assert (pos["stop"], pos["target"]) == ("80.00", "130.00")  # the exits came along
    live = [o for o in snap["orders"] if o["status"] == "OPEN"]
    assert {o["product"] for o in live} == {"NRML"} and len(live) == 2
    assert {o["product"] for o in snap["orders"] if o["role"] == "ENTRY"} == {"NRML"}
    assert snap["wallet"] == before["snapshot"]["wallet"]  # same money: no charges, same margin

    again = ready.post(url, json={"token": CE}).json()
    assert "No open intraday position" in again["error"]["message"]


@pytest.mark.parametrize(
    ("overnight", "intraday", "kept"),
    [
        ({"stop": "80", "target": "130"}, {"stop": "90"}, ("80.00", "130.00")),
        ({}, {"stop": "90", "target": "120"}, ("90.00", "120.00")),
        ({}, {}, (None, None)),
    ],
)
def test_more_lots_join_the_ones_held_overnight(
    ready: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    fake_angel: FakeAngel,
    overnight: dict[str, str],
    intraday: dict[str, str],
    kept: tuple[str | None, str | None],
) -> None:
    url = "/api/fno/paper/convert"
    ready.post("/api/fno/paper/orders", json=BUY | {"lots": 4} | overnight)
    ready.post(url, json={"token": CE})
    ready.post("/api/fno/paper/orders", json=BUY | {"lots": 2} | intraday)
    snap = ready.post(url, json={"token": CE}).json()
    [pos] = [p for p in snap["positions"] if p["qty"]]
    assert (pos["product"], pos["qty"], pos["stop"], pos["target"]) == ("NRML", 390, *kept)
    live = [o for o in snap["orders"] if o["status"] == "OPEN"]
    assert {o["qty"] for o in live} <= {390} and len(live) == sum(k is not None for k in kept)

    # one stop loss closes all six and takes the target with it
    fake_angel.quotes[CE] = {"ltp": 70, "close": 90, "depth": depth(69.5, 70.5)}
    monkeypatch.setattr(service, "now_ts", lambda: at(10, 1))
    snap = ready.post("/api/fno/paper/sync").json()
    left = sum(p["qty"] for p in snap["positions"])
    assert left == (390 if kept[0] is None else 0)
    if not left:
        assert not [o for o in snap["orders"] if o["status"] == "OPEN"]


def test_opposite_sides_are_not_joined(ready: TestClient) -> None:
    ready.post("/api/fno/paper/orders", json=BUY)
    ready.post("/api/fno/paper/convert", json={"token": CE})
    ready.post("/api/fno/paper/orders", json=BUY | {"side": "sell"})
    res = ready.post("/api/fno/paper/convert", json={"token": CE}).json()
    assert "opposite side" in res["error"]["message"]


@pytest.mark.parametrize("other", ["fresh", "stale"])
def test_square_off_leaves_the_lots_held_overnight(
    ready: TestClient, monkeypatch: pytest.MonkeyPatch, other: str
) -> None:
    """4 lots bought intraday and held overnight, then 2 more bought intraday: 15:15 closes
    only the 2, also in another server process (a fresh one, or one that read the fills
    before the change)."""
    ready.post("/api/fno/paper/orders", json=BUY | {"lots": 4})
    before = {
        k: [copy.copy(r) for r in v]
        for k, v in append_only._HELD.items()  # what the other process still holds
    }
    assert before
    ready.post("/api/fno/paper/convert", json={"token": CE})
    service.forget_fills()
    if other == "stale":
        append_only._HELD.update(before)
    snap = ready.post("/api/fno/paper/orders", json=BUY | {"lots": 2}).json()["snapshot"]
    assert {p["product"]: p["qty"] for p in snap["positions"]} == {"NRML": 260, "MIS": 130}

    monkeypatch.setattr(service, "now_ts", lambda: at(15, 16))
    snap = ready.post("/api/fno/paper/sync").json()
    assert {p["product"]: p["qty"] for p in snap["positions"] if p["qty"]} == {"NRML": 260}
    closed = [o for o in snap["orders"] if o["role"] == "SQUAREOFF"]
    assert [(o["product"], o["qty"]) for o in closed] == [("MIS", 130)]


def test_hold_overnight_only_before_the_square_off(
    ready: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    ready.post("/api/fno/paper/orders", json=BUY)
    monkeypatch.setattr(service, "now_ts", lambda: at(15, 16))
    late = ready.post("/api/fno/paper/convert", json={"token": CE}).json()
    # the sync before the check already squared it off at 15:15
    assert "No open intraday position" in late["error"]["message"]


def test_modify_pending_order(ready: TestClient) -> None:
    limit = ready.post("/api/fno/paper/orders", json=BUY | {"kind": "LIMIT", "price": "60"}).json()
    oid = limit["order"]["id"]

    moved = ready.patch(f"/api/fno/paper/orders/{oid}", json={"price": "70"}).json()
    assert (moved["order"]["status"], moved["order"]["price"]) == ("OPEN", "70.00")
    assert moved["snapshot"]["wallet"]["blocked"] == "4550.00"  # 70 x 65

    market = ready.patch(f"/api/fno/paper/orders/{oid}", json={}).json()
    assert market["order"]["kind"] == "MARKET" and market["order"]["status"] == "FILLED"
    assert market["order"]["fill_price"] == "100.50"

    again = ready.patch(f"/api/fno/paper/orders/{oid}", json={"price": "65"})
    assert again.status_code == 400 and "no longer pending" in again.json()["error"]["message"]

    friend = TestClient(ready.app, base_url="https://testserver")
    friend.post("/api/auth/login", json=FRIEND)
    assert friend.patch(f"/api/fno/paper/orders/{oid}", json={}).status_code == 404


def test_after_midnight_the_page_still_reports_the_last_session(
    ready: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    ready.post("/api/fno/paper/orders", json=BUY)
    ready.post("/api/fno/paper/exit", json={"token": CE, "product": "MIS"})
    tue = at(0, 10, DAY + timedelta(days=1))
    monkeypatch.setattr(service, "now_ts", lambda: tue)
    snap = ready.post("/api/fno/paper/sync").json()
    assert (snap["day"], snap["is_today"]) == (DAY.isoformat(), False)
    assert snap["today"]["trades"] == 1
    assert [o["role"] for o in snap["orders"]] == ["EXIT", "ENTRY"]  # the whole day, not half


def test_wallet_lock_is_a_row_lock_on_postgres() -> None:
    """SQLite (tests) ignores row locks; production Postgres must get FOR UPDATE."""
    from sqlalchemy.dialects import postgresql

    sql = str(service.lock_query(1).compile(dialect=postgresql.dialect()))  # type: ignore[no-untyped-call]
    assert sql.rstrip().endswith("FOR UPDATE")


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


def test_wallet_is_10_lakh_with_no_reset(ready: TestClient) -> None:
    """Owner 2026-12-15: Rs 10 lakh wallet, all of it trades, no reset."""
    assert ready.post("/api/fno/paper/reset").status_code == 404
    w = ready.post("/api/fno/paper/sync").json()["wallet"]
    assert (w["opening"], w["locked"], w["cash"]) == ("1000000.00", "0.00", "1000000.00")


def test_reconcile_job(ready: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    assert ready.post("/api/cron/fno-paper-reconcile").status_code == 401
    ready.post("/api/fno/paper/orders", json=BUY)
    monkeypatch.setattr(service, "now_ts", lambda: at(15, 45))
    ran = ready.post("/api/cron/fno-paper-reconcile", headers=AUTH).json()
    # the intraday position was squared off at 15:15
    assert ran == {"users": 1, "synced": 1, "skipped": 0, "fills": 1, "failed": 0}
