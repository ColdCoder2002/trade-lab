"""F&O watch signals end to end: every strategy at each 5-minute close shows in the app (never
on Telegram), with its ATM option, the user's lots and a one-tap paper trade; the call's own
signal links to the call; signals are today only and per user."""

from dataclasses import replace
from decimal import Decimal
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session, sessionmaker

from backend.api.routes import fno_calls as routes
from backend.db.models import AuthSession, FnoWatchSend, FnoWatchSignal, User
from backend.fno.backtest.strategy import Context, Signal, Strategy
from backend.fno.calls import decide
from backend.fno.calls import service as calls
from backend.fno.calls.taken import origins, taken
from backend.fno.paper import service
from backend.services.series import Bar
from tests.api import test_fno_calls as base
from tests.api.test_fno_calls import DAY, RUN, TEST, friend_of, passed
from tests.api.test_fno_paper import AUTH, FRIEND, SOON
from tests.fno.paper.helpers import at

D = Decimal
ready, sent = base.ready, base.sent  # the calls tests' fixtures


def also(ctx: Context) -> Signal | None:
    c = ctx.last.close
    return Signal("CE", c - 25, c + 50, "Second opinion")


SECOND = Strategy("test_also", "Test also", also)


@pytest.fixture
def two(monkeypatch: pytest.MonkeyPatch) -> None:
    both = (TEST, SECOND)
    by_key = {s.key: s for s in both}
    monkeypatch.setattr(calls, "ALL", both)
    monkeypatch.setattr(calls, "BY_KEY", by_key)
    monkeypatch.setattr(routes, "BY_KEY", by_key)


def test_every_strategy_shows_in_the_app_never_on_telegram(
    ready: TestClient, sent: list[Any]
) -> None:
    res = ready.post(RUN, json={}, headers=AUTH).json()
    assert res["made"] == 0 and sent == []  # not passed, not switched on: no call
    [w] = ready.get("/api/fno/calls").json()["watch"]
    assert w["side"] == "CE" and w["skipped"] is False and w["call_id"] is None
    assert w["label"].endswith("26000 CE") and D(w["entry"]) > 0
    assert D(w["stop"]) < D(w["entry"]) < D(w["target"])
    [why] = w["strategies"]
    assert why == {
        "key": "test_up",
        "name": "Test up",
        "tier": "untested",
        "reason": "Test breakout",
    }
    assert w["mine"]["lots"] >= 1 and w["mine"]["order_id"] is None
    # the same close is looked at once
    ready.post(RUN, json={}, headers=AUTH)
    assert len(ready.get("/api/fno/calls").json()["watch"]) == 1


def test_take_a_watch_signal_once_while_valid(
    ready: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    ready.post(RUN, json={}, headers=AUTH)
    [w] = ready.get("/api/fno/calls").json()["watch"]
    took = ready.post(f"/api/fno/calls/watch/{w['id']}/take").json()
    assert took["order_id"] > 0
    again = ready.post(f"/api/fno/calls/watch/{w['id']}/take").json()
    assert again["error"]["message"] == "You already took this signal."
    [mine] = ready.get("/api/fno/calls").json()["watch"]
    assert mine["mine"]["order_id"] == took["order_id"]
    [trip] = ready.get("/api/fno/paper/journal").json()["trips"]
    assert trip["call"] == "Test up" and trip["lots"] == w["mine"]["lots"]


def test_an_expired_signal_cannot_be_taken(
    ready: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    ready.post(RUN, json={}, headers=AUTH)
    [w] = ready.get("/api/fno/calls").json()["watch"]
    monkeypatch.setattr(service, "now_ts", lambda: w["valid_till"] + 1)
    res = ready.post(f"/api/fno/calls/watch/{w['id']}/take")
    assert res.status_code == 400 and "expired" in res.json()["error"]["message"]


def test_both_users_see_every_signal_and_their_trades_stay_apart(ready: TestClient) -> None:
    friend = friend_of(ready)
    ready.post(RUN, json={}, headers=AUTH)  # shadow mode
    [w] = ready.get("/api/fno/calls").json()["watch"]
    [theirs] = friend.get("/api/fno/calls").json()["watch"]
    assert theirs["id"] == w["id"] and theirs["mine"]["lots"] >= 1
    ready.post(f"/api/fno/calls/watch/{w['id']}/take", json={"lots": 2})
    [theirs] = friend.get("/api/fno/calls").json()["watch"]
    assert theirs["mine"]["order_id"] is None and theirs["mine"]["trade"] is None
    h = f"/api/fno/calls/history?from={DAY}&to={DAY}"
    [own], [other] = ready.get(h).json()["items"], friend.get(h).json()["items"]
    assert own["trade"] is not None and other["trade"] is None and own["id"] == other["id"]


def test_testing_off_hides_the_signals_for_that_user_only(ready: TestClient) -> None:
    friend = friend_of(ready)
    url = "/api/fno/calls/testing"
    assert ready.post(url, json={"on": False}).json() == {"off": ["test_up"]}
    ready.post(RUN, json={}, headers=AUTH)
    assert ready.get("/api/fno/calls").json()["watch"] == []
    [w] = friend.get("/api/fno/calls").json()["watch"]  # the friend's own switch is on
    day = f"/api/fno/calls/history?from={DAY}&to={DAY}"
    assert len(ready.get(day).json()["items"]) == 1  # still recorded
    assert ready.post(url, json={"on": True}).json() == {"off": []}
    assert [x["id"] for x in ready.get("/api/fno/calls").json()["watch"]] == [w["id"]]
    ready.post(f"/api/fno/calls/watch/{w['id']}/take", json={"lots": 2})
    ready.post(url, json={"strategy": "test_up", "on": False})
    assert len(ready.get("/api/fno/calls").json()["watch"]) == 1  # bought: never hidden


def test_testing_off_keeps_auto_buy_and_telegram_calls(ready: TestClient, sent: list[Any]) -> None:
    ready.post("/api/fno/calls/testing", json={"on": False})
    ready.post("/api/fno/strategies/test_up/alerts", json={"on": True})
    assert ready.post(RUN, json={}, headers=AUTH).json()["made"] == 1 and len(sent) == 1
    assert len(ready.get("/api/fno/calls").json()["calls"]) == 1


def test_the_friend_gets_their_own_after_shadow_mode(
    ready: TestClient, session_factory: sessionmaker[Session]
) -> None:
    ready.post("/api/fno/calls/shadow", json={"on": False})
    ready.post(RUN, json={}, headers=AUTH)
    friend = friend_of(ready)
    [w] = friend.get("/api/fno/calls").json()["watch"]
    assert w["mine"]["lots"] >= 1
    with session_factory() as db:
        assert db.scalar(select(func.count()).select_from(FnoWatchSend)) == 2


def test_the_calls_signal_links_to_it_and_watch_strategies_agree(
    ready: TestClient, sent: list[dict[str, Any]], two: None
) -> None:
    ready.post("/api/fno/strategies/test_up/alerts", json={"on": True})
    assert ready.post(RUN, json={}, headers=AUTH).json()["made"] == 1
    # Telegram counts the watch-only strategy too
    assert "2 strategies agree" in sent[0]["text"]
    page = ready.get("/api/fno/calls").json()
    [call] = page["calls"]
    [w] = page["watch"]
    assert w["call_id"] == call["id"] and w["mine"]["skip"] == "call"
    assert [x["key"] for x in w["strategies"]] == ["test_up", "test_also"]
    assert w["strategies"][0]["tier"] == "live" and D(w["entry"]) == D(call["entry"])
    res = ready.post(f"/api/fno/calls/watch/{w['id']}/take")
    assert res.json()["error"]["message"] == "Take it from its call."


def test_signals_are_kept_and_the_history_shows_them_per_user(
    ready: TestClient, session_factory: sessionmaker[Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    ready.post(RUN, json={}, headers=AUTH)
    [w] = ready.get("/api/fno/calls").json()["watch"]
    # the next trading day: yesterday's signal is still stored and shows in the history
    nxt = SOON  # the next session (DAY is the one before it)
    monkeypatch.setattr(service, "now_ts", lambda: at(10, 0, nxt, s=5))
    ready.post(RUN, json={}, headers=AUTH)
    with session_factory() as db:
        assert DAY in set(db.scalars(select(FnoWatchSignal.day)))
    assert all(x["id"] != w["id"] for x in ready.get("/api/fno/calls").json()["watch"])
    h = ready.get(f"/api/fno/calls/history?from={DAY}&to={nxt}").json()
    [item] = [x for x in h["items"] if x["day"] == str(DAY)]
    assert item["kind"] == "watch" and item["id"] == w["id"]
    assert [(x["name"], x["reason"]) for x in item["strategies"]] == [("Test up", "")]
    assert D(item["entry"]) == D(w["entry"]) and item["trade"] is None
    assert item["status"] == "OPEN" and item["small"] is None
    # a user who joined later sees the same history, without anyone's trades
    late = friend_of(ready).get(f"/api/fno/calls/history?from={DAY}&to={nxt}").json()["items"]
    assert [x["id"] for x in late] == [x["id"] for x in h["items"]]
    assert all(x["trade"] is None for x in late)
    bad = ready.get(f"/api/fno/calls/history?from={nxt}&to={DAY}")
    assert bad.status_code == 400


def test_a_tick_run_makes_no_watch_signal(
    ready: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(service, "now_ts", lambda: at(10, 0, DAY, s=5))
    ready.post(RUN, json={"tick": "26050"}, headers=AUTH)
    assert ready.get("/api/fno/calls").json()["watch"] == []


def test_a_passed_strategy_shows_its_tier(
    ready: TestClient, session_factory: sessionmaker[Session]
) -> None:
    passed(session_factory)
    ready.post(RUN, json={}, headers=AUTH)
    page = ready.get("/api/fno/calls").json()
    [w] = page["watch"]
    assert w["strategies"][0]["tier"] == "pass" and w["call_id"] == page["calls"][0]["id"]


def test_a_signal_is_tracked_to_its_target_and_shows_its_result_at_2_lots(
    ready: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    ready.post(RUN, json={}, headers=AUTH)
    [w] = ready.get("/api/fno/calls").json()["watch"]
    assert w["status"] == "OPEN" and w["small"] is None and w["token"] and w["lot_size"] > 0
    # Nifty reaches the signal's target in the 10:01 minute; the 10:03 run sees it
    top = int(D(w["target_level"]) * 100) + 100
    base.MARKET.bars1 = [Bar(at(10, 1, DAY), 2601000, top, 2600900, 2601500, 0)]
    monkeypatch.setattr(service, "now_ts", lambda: at(10, 3, DAY, s=5))
    ready.post(RUN, json={}, headers=AUTH)
    page = ready.get("/api/fno/calls").json()
    [done] = [x for x in page["watch"] if x["id"] == w["id"]]
    assert done["status"] == "TARGET" and done["exit_ts"] == at(10, 2, DAY)
    assert D(done["exit_price"]) == D(w["target"]) and D(done["r"]) > 0
    want = (D(w["target"]) - D(w["entry"])) * 2 * w["lot_size"]
    assert D(done["small"]) == want and page["small_lots"] == 2


def test_a_tick_closes_a_running_signal_at_once(
    ready: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    seen = ready.post(RUN, json={}, headers=AUTH).json()["watch"]
    [w] = ready.get("/api/fno/calls").json()["watch"]
    assert [(x["kind"], x["id"]) for x in seen] == [("watch", w["id"])]  # the watcher's levels
    monkeypatch.setattr(service, "now_ts", lambda: at(10, 1, DAY, s=20))
    res = ready.post(RUN, json={"tick": w["stop_level"]}, headers=AUTH).json()
    assert res["watch"] == [] and res["closed"] == 0  # `closed` counts calls
    [done] = ready.get("/api/fno/calls").json()["watch"]
    assert done["status"] == "STOP" and done["exit_ts"] == at(10, 1, DAY, s=20)


def test_the_users_own_trade_shows_on_the_card_and_in_the_history(
    ready: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    ready.post(RUN, json={}, headers=AUTH)
    [w] = ready.get("/api/fno/calls").json()["watch"]
    ready.post(f"/api/fno/calls/watch/{w['id']}/take", json={"lots": 2})
    [mine] = [x["mine"]["trade"] for x in ready.get("/api/fno/calls").json()["watch"]]
    assert D(mine["price"]) == D("100.5") and mine["qty"] == 2 * w["lot_size"]
    assert mine["exit"] is None
    sell = {"token": base.CE, "side": "sell", "product": "MIS", "kind": "MARKET", "lots": 2}
    assert ready.post("/api/fno/paper/orders", json=sell).status_code == 200
    h = ready.get(f"/api/fno/calls/history?from={DAY}&to={DAY}").json()
    [item] = h["items"]
    t = item["trade"]
    assert D(t["exit"]) == D("99.5") and t["closed_by"] == "ENTRY" and t["auto"] is False
    [trip] = ready.get("/api/fno/paper/journal").json()["trips"]  # the wallet's own figures
    assert D(t["net"]) == D(trip["net"]) and D(t["charges"]) == D(trip["charges"]) > 0


def test_lots_of_one_option_share_the_exit_and_its_charges(
    ready: TestClient, session_factory: sessionmaker[Session]
) -> None:
    ready.post(RUN, json={}, headers=AUTH)
    [w] = ready.get("/api/fno/calls").json()["watch"]
    ready.post(f"/api/fno/calls/watch/{w['id']}/take", json={"lots": 2})
    order = {"token": base.CE, "product": "MIS", "kind": "MARKET"}
    ready.post("/api/fno/paper/orders", json={**order, "side": "buy", "lots": 1})
    ready.post("/api/fno/paper/orders", json={**order, "side": "sell", "lots": 3})
    trips = ready.get("/api/fno/paper/journal").json()["trips"]
    with session_factory() as db:
        uid = db.scalar(select(User.id).where(User.client_code == "OWNER1"))
        assert uid is not None
        ids = [f.order_id for f in service.fills(db, uid) if f.side == "buy"]
        parts = taken(db, uid, ids)
        assert set(origins(db, uid, ids)) == {ids[0]}  # the second was the user's own order
        assert taken(db, uid + 1, ids) == {} and origins(db, uid + 1, ids) == {}
    assert [parts[i].qty for i in ids] == [2 * w["lot_size"], w["lot_size"]]
    nets = [parts[i].net or D(0) for i in ids]
    assert abs(sum(nets, D(0)) - sum((D(t["net"]) for t in trips), D(0))) <= D("0.02")


def test_an_open_position_names_its_strategy(ready: TestClient, two: None) -> None:
    friend = friend_of(ready)
    friend.post(AUTO, json={"strategy": "test_also", "on": True})
    ready.post(RUN, json={}, headers=AUTH)
    order = {"token": base.CE, "side": "buy", "product": "MIS", "kind": "MARKET", "lots": 1}
    ready.post("/api/fno/paper/orders", json=order)
    [theirs] = friend.post("/api/fno/paper/sync").json()["positions"]
    assert theirs["auto"] is True and theirs["strategy"] == "Test up +1"
    [mine] = ready.post("/api/fno/paper/sync").json()["positions"]
    assert mine["auto"] is False and mine["strategy"] == ""


def test_a_bought_signal_stays_in_the_wallet_when_its_testing_is_off(ready: TestClient) -> None:
    ready.post(RUN, json={}, headers=AUTH)
    page = ready.get("/api/fno/calls").json()
    [w] = page["watch"]
    assert w["testing"] is True and page["testing"] == 1
    ready.post(f"/api/fno/calls/watch/{w['id']}/take", json={"lots": 2})
    ready.post("/api/fno/calls/testing", json={"on": False})
    page = ready.get("/api/fno/calls").json()
    [w] = page["watch"]
    assert w["testing"] is False and w["mine"]["trade"] is not None and page["testing"] == 0


def test_take_a_signal_at_2_lots_only_or_at_the_sized_lots(ready: TestClient) -> None:
    ready.post(RUN, json={}, headers=AUTH)
    [w] = ready.get("/api/fno/calls").json()["watch"]
    bad = ready.post(f"/api/fno/calls/watch/{w['id']}/take", json={"lots": 3})
    assert bad.status_code == 400 and "Lots must be 2" in bad.json()["error"]["message"]
    took = ready.post(f"/api/fno/calls/watch/{w['id']}/take", json={"lots": 2}).json()
    assert took["order_id"] > 0
    [trip] = ready.get("/api/fno/paper/journal").json()["trips"]
    assert trip["lots"] == 2


AUTO = "/api/fno/calls/auto"


def test_auto_buys_a_testing_strategy_for_the_friend_in_shadow_mode(
    ready: TestClient, sent: list[Any]
) -> None:
    friend = friend_of(ready)
    friend.post(AUTO, json={"strategy": "test_up", "on": True})
    ready.post(RUN, json={}, headers=AUTH)
    page = friend.get("/api/fno/calls").json()
    [w] = page["watch"]
    assert page["shadow"] is True and w["mine"]["auto"] is True and w["mine"]["auto_note"] == ""
    assert w["mine"]["trade"]["qty"] == 2 * w["lot_size"] and sent == []
    [trip] = friend.get("/api/fno/paper/journal").json()["trips"]
    assert trip["lots"] == 2 and trip["call"] == "Test up"
    # the owner has no switch on: the signal is only shown, nothing in their wallet
    [own] = ready.get("/api/fno/calls").json()["watch"]
    assert own["mine"]["order_id"] is None and own["mine"]["auto"] is False
    assert ready.get("/api/fno/paper/journal").json()["trips"] == []
    # the same close never buys twice
    ready.post(RUN, json={}, headers=AUTH)
    assert len(friend.get("/api/fno/paper/journal").json()["trips"]) == 1


def test_auto_buys_once_when_two_strategies_agree(ready: TestClient, two: None) -> None:
    for key in ("test_up", "test_also"):
        ready.post(AUTO, json={"strategy": key, "on": True})
    ready.post(RUN, json={}, headers=AUTH)
    [trip] = ready.get("/api/fno/paper/journal").json()["trips"]
    assert trip["lots"] == 2


def test_auto_buys_a_call_that_the_users_strategy_agrees_with(
    ready: TestClient, sent: list[dict[str, Any]], two: None
) -> None:
    friend = friend_of(ready)
    friend.post(AUTO, json={"strategy": "test_also", "on": True})
    ready.post("/api/fno/strategies/test_up/alerts", json={"on": True})
    assert ready.post(RUN, json={}, headers=AUTH).json()["made"] == 1
    [call] = friend.get("/api/fno/calls").json()["calls"]
    assert call["strategy"] == "test_up" and call["mine"]["auto"] is True
    assert call["mine"]["trade"]["qty"] == 2 * call["lot_size"]
    [trip] = friend.get("/api/fno/paper/journal").json()["trips"]  # the call only, not its signal
    assert trip["lots"] == 2 and len(sent) == 1  # shadow mode: Telegram to the owner only


def test_auto_without_a_login_says_why_and_a_tap_still_works(
    ready: TestClient, session_factory: sessionmaker[Session]
) -> None:
    friend = friend_of(ready)
    friend.post(AUTO, json={"strategy": "test_up", "on": True})
    with session_factory() as db:
        uid = db.scalar(select(User.id).where(User.client_code == FRIEND["client_code"]))
        db.execute(delete(AuthSession).where(AuthSession.user_id == uid))
        db.commit()
    ready.post(RUN, json={}, headers=AUTH)
    friend = friend_of(ready)  # logs in after the signal
    [w] = friend.get("/api/fno/calls").json()["watch"]
    assert w["mine"]["auto_note"] == "Log in to Angel for the day." and w["mine"]["skip"] == ""
    assert w["mine"]["order_id"] is None
    took = friend.post(f"/api/fno/calls/watch/{w['id']}/take", json={"lots": 2})
    assert took.status_code == 200
    [w] = friend.get("/api/fno/calls").json()["watch"]
    assert w["mine"]["auto"] is False and w["mine"]["trade"] is not None


def test_auto_does_not_buy_while_paused(ready: TestClient) -> None:
    ready.post(AUTO, json={"strategy": "test_up", "on": True})
    ready.post("/api/fno/calls/pause", json={"on": True})
    ready.post(RUN, json={}, headers=AUTH)
    [w] = ready.get("/api/fno/calls").json()["watch"]
    assert w["mine"]["order_id"] is None


def test_auto_leaves_a_signal_against_the_trend(
    ready: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    ready.post(AUTO, json={"strategy": "test_up", "on": True})
    scan = decide.scan
    monkeypatch.setattr(decide, "scan", lambda *a: [replace(h, skipped=True) for h in scan(*a)])
    ready.post(RUN, json={}, headers=AUTH)
    [w] = ready.get("/api/fno/calls").json()["watch"]
    assert w["skipped"] is True and w["mine"]["order_id"] is None
