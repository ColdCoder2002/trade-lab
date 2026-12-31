"""Straddle / strangle live, end to end: bought at 09:20 on the expiry day only, both options
or neither, the trailing exit from the watcher's prices, and each user's own wallet."""

from decimal import Decimal
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from backend.api.routes import fno_calls as routes
from backend.db.models import FnoWatchSend, FnoWatchSignal
from backend.fno.calls import pairs
from backend.fno.calls import service as calls
from backend.fno.paper import orders, service
from backend.fno.paper.prices import OptionQuote
from backend.fno.strategies.pairs import PAIRS
from backend.services import holidays
from tests.api import test_fno_calls as base
from tests.api.test_fno_calls import DAY, RUN, five, friend_of
from tests.api.test_fno_paper import AUTH, depth
from tests.conftest import FakeAngel
from tests.fno.helpers import chain
from tests.fno.paper.helpers import at

D = Decimal
ready, sent = base.ready, base.sent  # the calls tests' fixtures
CALL, PUT = "5040", "5041"  # 26000 CE and PE, expiring on DAY
AUTO = "/api/fno/calls/auto"
KEY = "expiry_straddle"


class Prices:
    """Both options' prices, the same for the owner's market and everyone's wallet."""

    def __init__(self, angel: FakeAngel) -> None:
        self.angel = angel
        self.ltp: dict[str, Decimal] = {}

    def set(self, call: float, put: float) -> None:
        self.ltp = {CALL: D(str(call)), PUT: D(str(put))}
        for t, p in self.ltp.items():
            v = float(p)
            self.angel.quotes[t] = {"ltp": v, "close": 90, "depth": depth(v, v)}

    def quotes(self, tokens: list[str]) -> dict[str, OptionQuote]:
        return {t: OptionQuote(p, D(90), (), ()) for t, p in self.ltp.items() if t in tokens}


@pytest.fixture
def market(ready: TestClient, fake_angel: FakeAngel, monkeypatch: pytest.MonkeyPatch) -> Prices:
    by_key = {s.key: s for s in PAIRS}
    for mod in (calls, pairs):
        monkeypatch.setattr(mod, "ALL", PAIRS[:1])
        monkeypatch.setattr(mod, "BY_KEY", by_key)
    monkeypatch.setattr(routes, "BY_KEY", by_key)
    rows = chain(DAY, range(25000, 27050, 50), 5000)
    ready.post("/api/cron/fno/contracts", json={"rows": rows}, headers=AUTH)
    p = Prices(fake_angel)
    p.set(100, 80)
    monkeypatch.setattr(base.MARKET, "quotes", p.quotes)
    clock(monkeypatch, 9, 20)
    return p


def clock(monkeypatch: pytest.MonkeyPatch, h: int, m: int, s: int = 5) -> None:
    monkeypatch.setattr(service, "now_ts", lambda: at(h, m, DAY, s=s))
    before = holidays.previous_trading_day(DAY)
    base.MARKET.bars5 = five(before, 75) + five(DAY, ((h - 9) * 60 + m - 15) // 5)


def run(c: TestClient, **body: Any) -> dict[str, Any]:
    res = c.post(RUN, json=body, headers=AUTH)
    assert res.status_code == 200
    out: dict[str, Any] = res.json()
    return out


def one(c: TestClient) -> dict[str, Any]:
    [w] = c.get("/api/fno/calls").json()["watch"]
    out: dict[str, Any] = w
    return out


def test_bought_at_0920_with_both_options_added_up(ready: TestClient, market: Prices) -> None:
    res = run(ready)
    w = one(ready)
    assert res["note"] == "" and res["watch"] == []  # Nifty's level says nothing about it
    [p] = res["pairs"]
    assert p["id"] == w["id"] and p["tokens"] == [CALL, PUT]
    assert [D(p[k]) for k in ("entry", "peak", "give_pct")] == [D(180), D(180), D(30)]
    assert w["label"].endswith("26000 CE + 26000 PE") and w["side"] == "SD"
    assert [D(w["entry"]), D(w["stop"])] == [D(180), D(126)] and w["target"] is None
    assert w["token"] == CALL and w["pair"]["token2"] == PUT and w["mine"]["order_id"] is None
    assert len(run(ready)["pairs"]) == 1  # once a day


def test_only_on_the_expiry_day_and_only_in_the_morning(
    ready: TestClient, market: Prices, monkeypatch: pytest.MonkeyPatch
) -> None:
    clock(monkeypatch, 9, 35)
    assert run(ready)["pairs"] == []


def test_missed_at_0920_it_is_bought_at_the_next_close(
    ready: TestClient, market: Prices, monkeypatch: pytest.MonkeyPatch
) -> None:
    full, market.ltp = market.ltp, {CALL: D(100)}  # no price for the put
    assert run(ready)["pairs"] == []
    market.ltp = full
    clock(monkeypatch, 9, 25)
    assert len(run(ready)["pairs"]) == 1


def test_the_trailing_exit_books_the_profit_in_each_wallet(
    ready: TestClient, market: Prices, monkeypatch: pytest.MonkeyPatch
) -> None:
    friend = friend_of(ready)
    friend.post(AUTO, json={"strategy": KEY, "on": True})
    run(ready)
    mine = one(friend)["mine"]
    assert mine["auto"] is True and mine["auto_note"] == ""
    assert D(mine["trade"]["price"]) == 180 and mine["trade"]["exit"] is None
    held = friend.post("/api/fno/paper/sync").json()["positions"]
    assert {p["token"] for p in held} == {CALL, PUT}
    assert all(p["strategy"] == "Expiry straddle" and p["auto"] and not p["stop"] for p in held)
    assert one(ready)["mine"]["order_id"] is None  # the owner has no switch on

    # +100: the floor is now 280 - 30% of 100 = 250; still open above it
    clock(monkeypatch, 9, 41)
    market.set(260, 20)
    wid = one(ready)["id"]
    [p] = run(ready, pairs=[{"id": wid, "peak": 280}])["pairs"]
    assert D(p["peak"]) == 280
    # a tick reached the floor: sold now, at the price of the moment
    clock(monkeypatch, 9, 43)
    market.set(232, 19)
    assert run(ready, pairs=[{"id": wid, "peak": 280, "last": 250}])["pairs"] == []
    w = one(friend)
    assert w["status"] == "TARGET" and D(w["exit_price"]) == 251
    assert D(w["small"]) == (251 - 180) * 2 * w["lot_size"]
    t = w["mine"]["trade"]
    assert D(t["exit"]) == 251 and t["closed_by"] == "TARGET" and D(t["net"]) > 0
    trips = friend.get("/api/fno/paper/journal").json()["trips"]
    assert len(trips) == 2 and sum(D(x["net"]) for x in trips) == D(t["net"])
    assert friend.post("/api/fno/paper/sync").json()["positions"] == [] or all(
        x["qty"] == 0 for x in friend.post("/api/fno/paper/sync").json()["positions"]
    )
    h = friend.get(f"/api/fno/calls/history?from={DAY}&to={DAY}").json()["items"]
    assert [D(x["trade"]["net"]) for x in h] == [D(t["net"])]


def test_the_stop_and_the_end_of_the_day(
    ready: TestClient,
    market: Prices,
    monkeypatch: pytest.MonkeyPatch,
    session_factory: sessionmaker[Session],
) -> None:
    run(ready)
    clock(monkeypatch, 11, 0)
    market.set(70, 56)
    run(ready)
    w = one(ready)
    assert w["status"] == "STOP" and D(w["exit_price"]) == 126 and D(w["r"]) == -1
    with session_factory() as db:  # the same one, still open at 15:15
        row = db.scalar(select(FnoWatchSignal))
        assert row is not None
        row.status, row.exit_price, row.exit_ts = "OPEN", None, None
        db.commit()
    clock(monkeypatch, 15, 15)
    market.set(150, 5)
    run(ready)
    assert one(ready)["status"] == "CLOSE" and D(one(ready)["exit_price"]) == 155


def test_a_tap_buys_both_or_neither(
    ready: TestClient, market: Prices, monkeypatch: pytest.MonkeyPatch, fake_angel: FakeAngel
) -> None:
    run(ready)
    w = one(ready)
    url = f"/api/fno/calls/watch/{w['id']}/take"
    # the put's price is gone the moment after the call is bought
    place, seen = orders.place, []

    def second_fails(*a: Any, **k: Any) -> Any:
        seen.append(a)
        if len(seen) == 2:
            raise orders.OrderError("No price for this option right now. Try again.")
        return place(*a, **k)

    monkeypatch.setattr(orders, "place", second_fails)
    assert ready.post(url, json={"lots": 2}).status_code == 400
    assert one(ready)["mine"]["order_id"] is None
    [trip] = ready.get("/api/fno/paper/journal").json()["trips"]
    assert trip["closed_ts"] is not None  # the call was sold again
    monkeypatch.setattr(orders, "place", place)
    market.set(110, 85)
    high = ready.post(url, json={"lots": 2})
    assert high.status_code == 400 and "above the max entry" in high.json()["error"]["message"]
    market.set(101, 81)
    assert ready.post(url, json={"lots": 2}).status_code == 200
    assert D(one(ready)["mine"]["trade"]["price"]) == 182
    assert ready.post(url, json={"lots": 2}).status_code == 400  # once


def test_a_sale_that_fails_is_tried_again(
    ready: TestClient,
    market: Prices,
    monkeypatch: pytest.MonkeyPatch,
    session_factory: sessionmaker[Session],
) -> None:
    ready.post(AUTO, json={"strategy": KEY, "on": True})
    run(ready)
    clock(monkeypatch, 9, 50)
    market.set(60, 50)
    sell = pairs._sell

    def down(*a: Any) -> None:
        raise RuntimeError("Angel is down")

    monkeypatch.setattr(pairs, "_sell", down)
    run(ready)
    assert one(ready)["status"] == "STOP" and one(ready)["mine"]["trade"]["exit"] is None
    monkeypatch.setattr(pairs, "_sell", sell)
    run(ready)
    t = one(ready)["mine"]["trade"]
    assert D(t["exit"]) == 110 and t["closed_by"] == "STOP"
    run(ready)
    assert len(ready.get("/api/fno/paper/journal").json()["trips"]) == 2
    with session_factory() as db:
        assert db.scalars(select(FnoWatchSend.sold).order_by(FnoWatchSend.id)).all()[0] is True


def test_other_lots_of_the_same_option_are_kept(
    ready: TestClient, market: Prices, monkeypatch: pytest.MonkeyPatch
) -> None:
    ready.post(AUTO, json={"strategy": KEY, "on": True})
    run(ready)
    own = {"token": CALL, "side": "buy", "product": "MIS", "kind": "MARKET", "lots": 1}
    assert ready.post("/api/fno/paper/orders", json=own).status_code == 200
    clock(monkeypatch, 9, 50)
    market.set(60, 50)
    run(ready)
    held = [p for p in ready.post("/api/fno/paper/sync").json()["positions"] if p["qty"]]
    assert [(p["token"], p["qty"]) for p in held] == [(CALL, one(ready)["lot_size"])]


def test_telegram_only_when_the_switch_is_on(
    ready: TestClient, market: Prices, monkeypatch: pytest.MonkeyPatch, sent: list[dict[str, Any]]
) -> None:
    ready.post(f"/api/fno/strategies/{KEY}/alerts", json={"on": True})
    run(ready)
    [m] = sent
    assert m["chat"] == 11 and "26000 CE + 26000 PE" in m["text"] and "₹180" in m["text"]
    clock(monkeypatch, 9, 50)
    market.set(60, 50)
    run(ready)
    assert "SL hit" in sent[-1]["text"] and len(sent) == 2
