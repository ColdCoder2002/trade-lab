"""Market simulator API: login required, past days only, the clock only moves forward, fills at
the replayed price, stops on a later sync, per-user wallets, never the paper wallet, no Angel."""

from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from backend.db.models import FnoPaperFill, FnoPaperOrder, FnoSimFill
from backend.fno.sim import day as sd
from tests.conftest import FakeAngel
from tests.fno.sim.helpers import DAY, PREV, at, seed

OWNER = {"client_code": "OWNER1", "mpin": "1111", "totp": "123456"}
FRIEND = {"client_code": "FRIEND2", "mpin": "2222", "totp": "654321", "api_key": "friendKey22"}
T0 = at(DAY, 10, 0)


@pytest.fixture
def ready(client: TestClient, session_factory: sessionmaker[Session]) -> TestClient:
    sd.clear_memo()
    with session_factory() as db:
        seed(db)
    client.post("/api/auth/login", json=OWNER)
    return client


def _token(c: TestClient, strike: int, opt: str) -> str:
    p = c.get("/api/fno/sim/day", params={"date": DAY.isoformat()}).json()
    return str(next(o["token"] for o in p["options"] if o["strike"] == strike and o["opt"] == opt))


def _buy(token: str, ts: int, **kw: object) -> dict[str, object]:
    return {"ts": ts, "token": token, "side": "buy", "kind": "MARKET", "lots": 1} | kw


def test_needs_login(client: TestClient) -> None:
    assert client.get("/api/fno/sim/days").status_code == 401
    assert client.post("/api/fno/sim/sync", json={}).status_code == 401
    assert client.post("/api/fno/sim/start", json={"day": DAY.isoformat()}).status_code == 401


def test_days_and_day_packet(ready: TestClient) -> None:
    days = ready.get("/api/fno/sim/days").json()
    assert days["days"] == [PREV.isoformat(), DAY.isoformat()] and days["real_from"] is None
    assert days["bhav_from"] is None and days["packet"] == f"{sd.VERSION}.0"
    r = ready.get("/api/fno/sim/day", params={"date": DAY.isoformat(), "v": days["packet"]})
    assert r.status_code == 200 and "max-age" in r.headers["cache-control"]
    assert r.json()["day"] == DAY.isoformat()
    missing = ready.get("/api/fno/sim/day", params={"date": "2025-12-31"})
    assert missing.status_code == 404 and missing.json()["error"]["code"] == "sim_day_missing"
    future = ready.get("/api/fno/sim/day", params={"date": "2099-01-01"})
    assert future.status_code == 400


def test_order_flow_and_no_angel(ready: TestClient, fake_angel: FakeAngel) -> None:
    calls = len(fake_angel.calls)
    assert ready.post("/api/fno/sim/sync", json={}).json()["sim_day"] is None
    started = ready.post("/api/fno/sim/start", json={"day": DAY.isoformat()}).json()
    assert started["sim_day"] == DAY.isoformat() and started["clock_ts"] == at(DAY, 9, 15)
    assert started["wallet"]["cash"] == "500000.00"

    ce = _token(ready, 26000, "CE")
    day = sd.SimDay(ready.get("/api/fno/sim/day", params={"date": DAY.isoformat()}).json())
    ltp = day.price(ce, T0)
    assert ltp is not None
    placed = ready.post("/api/fno/sim/orders", json=_buy(ce, T0, stop=str(ltp - 1))).json()
    fill = Decimal(placed["order"]["fill_price"])
    assert placed["order"]["status"] == "FILLED"
    assert ltp < fill <= ltp * Decimal("1.0026")  # market buy: the replayed price + slippage
    pos = placed["snapshot"]["positions"][0]
    assert pos["qty"] == 65 and pos["product"] == "MIS" and pos["stop"] is not None
    assert placed["snapshot"]["clock_ts"] == T0

    # time passes: the stop is hit somewhere in the next hour of the replay
    later = ready.post("/api/fno/sim/sync", json={"ts": at(DAY, 14, 0)}).json()
    assert later["positions"][0]["qty"] == 0 and later["today"]["stops"] == 1
    assert len(fake_angel.calls) == calls  # the simulator never calls Angel


def test_clock_only_moves_forward(ready: TestClient) -> None:
    ready.post("/api/fno/sim/start", json={"day": DAY.isoformat()})
    ce = _token(ready, 26000, "CE")
    assert ready.post("/api/fno/sim/sync", json={"ts": T0}).status_code == 200
    back = ready.post("/api/fno/sim/sync", json={"ts": T0 - 60})
    assert back.status_code == 409 and "can't go back" in back.json()["error"]["message"]
    late = ready.post("/api/fno/sim/orders", json=_buy(ce, at(DAY, 16, 0)))
    assert late.status_code == 409
    other_day = ready.post("/api/fno/sim/orders", json=_buy(ce, at(PREV, 10, 0)))
    assert other_day.status_code == 409


def test_only_intraday_and_known_options(ready: TestClient) -> None:
    ready.post("/api/fno/sim/start", json={"day": DAY.isoformat()})
    ce = _token(ready, 26000, "CE")
    nrml = ready.post("/api/fno/sim/orders", json=_buy(ce, T0, product="NRML"))
    assert nrml.status_code == 422
    unknown = ready.post("/api/fno/sim/orders", json=_buy("S260106C99000", T0))
    assert unknown.status_code == 400


def test_new_day_closes_the_old_one_and_reset(ready: TestClient) -> None:
    ready.post("/api/fno/sim/start", json={"day": PREV.isoformat()})
    pe = _token(ready, 26000, "PE")  # same strikes exist on both days here
    p = ready.get("/api/fno/sim/day", params={"date": PREV.isoformat()}).json()
    tok = next(o["token"] for o in p["options"] if o["strike"] == 26000 and o["opt"] == "PE")
    assert ready.post("/api/fno/sim/orders", json=_buy(tok, at(PREV, 11, 0))).status_code == 200
    assert pe  # the next day's chain loads too
    moved = ready.post("/api/fno/sim/start", json={"day": DAY.isoformat()}).json()
    assert all(x["qty"] == 0 for x in moved["positions"])  # squared off at 15:15 on PREV
    assert Decimal(moved["wallet"]["cash"]) != Decimal(500000)
    reset = ready.post("/api/fno/sim/reset").json()
    assert reset["wallet"]["cash"] == "500000.00" and reset["sim_day"] is None


def test_wallets_are_per_user_and_never_the_paper_one(
    ready: TestClient, session_factory: sessionmaker[Session]
) -> None:
    ready.post("/api/fno/sim/start", json={"day": DAY.isoformat()})
    ce = _token(ready, 26000, "CE")
    limit = _buy(ce, T0, kind="LIMIT", price="0.05")
    order_id = ready.post("/api/fno/sim/orders", json=limit).json()["order"]["id"]
    ready.post("/api/auth/logout")
    ready.post("/api/auth/login", json=FRIEND)
    friend = ready.post("/api/fno/sim/sync", json={}).json()
    assert friend["orders"] == [] and friend["sim_day"] is None
    ready.post("/api/fno/sim/start", json={"day": DAY.isoformat()})
    gone = ready.delete(f"/api/fno/sim/orders/{order_id}", params={"ts": T0})
    assert gone.status_code == 404
    with session_factory() as db:
        assert db.scalar(select(func.count()).select_from(FnoPaperOrder)) == 0
        assert db.scalar(select(func.count()).select_from(FnoPaperFill)) == 0
        assert db.scalar(select(func.count()).select_from(FnoSimFill)) == 0  # limit still pending


def test_replaying_a_day_starts_clean(ready: TestClient) -> None:
    """A day played again shows only the new run: earlier runs' orders and trades are history."""
    ready.post("/api/fno/sim/start", json={"day": DAY.isoformat()})
    ce = _token(ready, 26000, "CE")
    ready.post("/api/fno/sim/orders", json=_buy(ce, T0))
    first = ready.post("/api/fno/sim/sync", json={"ts": at(DAY, 11, 0)}).json()
    assert len(first["orders"]) == 1 and len(first["marks"]) == 1
    ready.post("/api/fno/sim/start", json={"day": PREV.isoformat()})
    again = ready.post("/api/fno/sim/start", json={"day": DAY.isoformat()}).json()
    assert again["orders"] == [] and again["marks"] == []
    assert again["today"]["trades"] == 0 and again["today"]["realized"] == "0"
    assert all(p["qty"] == 0 and p["charges_today"] == "0" for p in again["positions"])
    trips = ready.get("/api/fno/sim/trades", params={"contract": ce, "ts": T0})
    assert trips.status_code == 404
    assert Decimal(again["wallet"]["cash"]) != Decimal(500000)  # cash carries over
