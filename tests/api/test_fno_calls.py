"""F&O live calls end to end with a fake market and a fake Telegram: owner-only switches, a
call at a 5-minute close (shadow mode: owner only, TEST), one-tap paper trade, the target
hit on a tick, pause, and each user seeing only the calls sent to them."""

import json
from collections import Counter
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from backend.api.routes import fno_calls as routes
from backend.api.routes import fno_journal
from backend.db.models import FnoBacktest, FnoCall, TelegramLink, User
from backend.fno.backtest import store as bt_store
from backend.fno.backtest.strategy import Context, Signal, Strategy
from backend.fno.calls import bot
from backend.fno.calls import service as calls
from backend.fno.paper import service
from backend.fno.paper.prices import OptionQuote
from backend.fno.paper.types import Level
from backend.integrations import telegram
from backend.services import holidays
from backend.services.series import Bar
from tests.api.test_fno_paper import AUTH, FRIEND, OWNER, SECRET, SOON, depth
from tests.conftest import FakeAngel
from tests.fno.helpers import chain
from tests.fno.paper.helpers import at

D = Decimal
DAY = holidays.previous_trading_day(SOON)  # a session a few days before the expiry
CE = "1040"  # 26000 CE


def up(ctx: Context) -> Signal | None:
    c = ctx.last.close
    return Signal("CE", c - 20, c + 40, "Test breakout")


TEST = Strategy("test_up", "Test up", up)


def five(day: date, n: int) -> list[Bar]:
    first = at(9, 15, day)
    return [Bar(first + i * 300, 2600000, 2600500, 2599500, 2600100, 0) for i in range(n)]


@dataclass
class FakeMarket:
    bars5: list[Bar] = field(default_factory=list)
    bars1: list[Bar] = field(default_factory=list)
    spot: Decimal = field(default_factory=lambda: D(26010))

    def index5(self, a: date, b: date) -> list[Bar]:
        return [x for x in self.bars5 if a <= date.fromtimestamp(x.ts) <= b]

    def fut5(self, token: str, day: date) -> list[Bar]:
        return []

    def index1(self, day: date) -> list[Bar]:
        return self.bars1

    def spot_vix(self) -> tuple[Decimal, Decimal | None]:
        return self.spot, None

    def quotes(self, tokens: list[str]) -> dict[str, OptionQuote]:
        q = OptionQuote(D(100), D(90), (Level(D("99.5"), 1000),), (Level(D("100.5"), 1000),))
        return dict.fromkeys(tokens, q)


MARKET = FakeMarket()


@pytest.fixture
def sent(monkeypatch: pytest.MonkeyPatch) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []

    def fake(
        chat_id: int, text: str, buttons: Any = None, reply_to: Any = None, silent: bool = False
    ) -> int:
        out.append({"chat": chat_id, "text": text, "buttons": buttons, "reply_to": reply_to})
        return 100 + len(out)

    monkeypatch.setattr(telegram, "send_message", fake)
    monkeypatch.setattr(telegram, "send", lambda chat, text: fake(chat, text) > 0)
    return out


@pytest.fixture
def ready(
    client: TestClient,
    fake_angel: FakeAngel,
    session_factory: sessionmaker[Session],
    monkeypatch: pytest.MonkeyPatch,
) -> TestClient:
    monkeypatch.setenv("CRON_SECRET", SECRET)
    monkeypatch.setattr(service, "now_ts", lambda: at(10, 0, DAY, s=5))
    monkeypatch.setattr(calls, "ALL", (TEST,))
    monkeypatch.setattr(calls, "BY_KEY", {TEST.key: TEST})
    monkeypatch.setattr(routes, "BY_KEY", {TEST.key: TEST})
    monkeypatch.setattr(fno_journal, "BY_KEY", {TEST.key: TEST})
    MARKET.bars5 = (
        five(holidays.previous_trading_day(holidays.previous_trading_day(DAY)), 75)
        + five(holidays.previous_trading_day(DAY), 75)
        + five(DAY, 9)  # 09:15 ... 09:55, closed at 10:00
    )
    MARKET.bars1 = []
    monkeypatch.setattr(routes, "AngelMarket", lambda client, token: MARKET)
    rows = chain(SOON, range(25000, 27050, 50), 1000)
    assert (
        client.post("/api/cron/fno/contracts", json={"rows": rows}, headers=AUTH).status_code == 200
    )
    fake_angel.quotes["99926000"] = {"ltp": 26010, "close": 25900}
    fake_angel.quotes[CE] = {"ltp": 100, "close": 90, "depth": depth(99.5, 100.5)}
    client.post("/api/auth/login", json=OWNER)
    friend = TestClient(client.app, base_url="https://testserver")
    friend.post("/api/auth/login", json=FRIEND)
    with session_factory() as db:
        for code, chat in (("OWNER1", 11), ("FRIEND2", 22)):
            user = db.scalar(select(User).where(User.client_code == code))
            assert user is not None
            db.add(TelegramLink(user_id=user.id, chat_id=chat, alerts="fills"))
        db.commit()
    return client


def friend_of(c: TestClient) -> TestClient:
    f = TestClient(c.app, base_url="https://testserver")
    f.post("/api/auth/login", json=FRIEND)
    return f


RUN = "/api/cron/fno/calls/run"


def passed(session_factory: sessionmaker[Session], key: str = "test_up") -> None:
    """Store a passing backtest for the test strategy (only passed or switched-on ones call)."""
    with session_factory() as db:
        bt_store.save(db, TEST, [], Counter(), [DAY])
        row = db.get(FnoBacktest, key)
        assert row is not None
        row.card = json.dumps({"passed": True})
        db.commit()


def test_not_passed_and_switched_off_makes_no_call(
    ready: TestClient, sent: list[Any], session_factory: sessionmaker[Session]
) -> None:
    with session_factory() as db:  # a failed backtest: watch only
        bt_store.save(db, TEST, [], Counter(), [DAY])
    assert ready.post(RUN, json={}, headers=AUTH).json()["made"] == 0
    assert ready.get("/api/fno/calls").json()["calls"] == [] and sent == []


def test_passed_strategy_calls_in_the_app_telegram_only_when_switched_on(
    ready: TestClient,
    sent: list[Any],
    monkeypatch: pytest.MonkeyPatch,
    session_factory: sessionmaker[Session],
) -> None:
    passed(session_factory)
    assert ready.post(RUN, json={}).status_code == 401
    res = ready.post(RUN, json={}, headers=AUTH).json()
    # alerts off: the call is made and shown in the app, nothing goes to Telegram
    assert res["active"] is True and res["made"] == 1 and sent == []
    [call] = ready.get("/api/fno/calls").json()["calls"]
    assert call["status"] == "OPEN" and call["mine"]["lots"] >= 1 and call["mine"]["skip"] == ""
    # never traded on its own: only a tap takes it
    assert ready.get("/api/fno/paper/journal").json()["trips"] == []
    # no owner login while every alert is off: no Telegram notice either
    monkeypatch.setattr(routes, "owner_client", lambda db, angel: None)
    assert ready.post(RUN, json={}, headers=AUTH).json()["note"] == "no session"
    assert sent == []


def test_only_the_owner_switches(ready: TestClient) -> None:
    friend = friend_of(ready)
    assert friend.post("/api/fno/strategies/test_up/alerts", json={"on": True}).status_code == 403
    assert friend.post("/api/fno/calls/shadow", json={"on": False}).status_code == 403
    res = ready.post("/api/fno/strategies/test_up/alerts", json={"on": True}).json()
    assert res["switches"] == [{"key": "test_up", "name": "Test up", "alerts": True}]
    assert res["owner"] is True and res["shadow"] is True
    assert ready.post("/api/fno/strategies/nope/alerts", json={"on": True}).status_code == 404


def test_call_take_and_target(
    ready: TestClient,
    sent: list[dict[str, Any]],
    monkeypatch: pytest.MonkeyPatch,
    session_factory: sessionmaker[Session],
) -> None:
    ready.post("/api/fno/strategies/test_up/alerts", json={"on": True})
    res = ready.post(RUN, json={}, headers=AUTH).json()
    assert res["made"] == 1 and len(res["watch"]) == 1
    # shadow mode: the owner only, marked TEST, with the buttons
    [msg] = sent
    assert msg["chat"] == 11 and "TEST" in msg["text"] and "BUY NIFTY" in msg["text"]
    assert msg["buttons"][0][0][2].startswith("fc:take:")
    # the same close never makes a second call
    assert ready.post(RUN, json={}, headers=AUTH).json()["made"] == 0

    mine = ready.get("/api/fno/calls").json()
    [call] = mine["calls"]
    assert call["status"] == "OPEN" and call["side"] == "CE" and call["mine"]["lots"] >= 1
    assert call["label"].endswith("26000 CE") and call["test"] is True
    # it shows to the friend too (Telegram went to the owner only)
    [theirs] = friend_of(ready).get("/api/fno/calls").json()["calls"]
    assert theirs["id"] == call["id"] and theirs["mine"]["lots"] >= 1

    took = ready.post(f"/api/fno/calls/{call['id']}/take").json()
    assert took["order_id"] > 0
    again = ready.post(f"/api/fno/calls/{call['id']}/take").json()
    assert again["error"]["message"] == "You already took this call."
    [trip] = ready.get("/api/fno/paper/journal").json()["trips"]
    assert trip["call"] == "Test up" and trip["lots"] == call["mine"]["lots"]
    # the owner's trade is not the friend's
    [theirs] = friend_of(ready).get("/api/fno/calls").json()["calls"]
    assert theirs["mine"]["order_id"] is None and theirs["mine"]["trade"] is None
    assert friend_of(ready).get("/api/fno/paper/journal").json()["trips"] == []

    # a tick at the target closes the call: +R, the reply goes under the call message
    hit = ready.post(RUN, json={"tick": call["target_level"]}, headers=AUTH).json()
    assert hit["closed"] == 1 and hit["watch"] == []
    with session_factory() as db:
        row = db.get(FnoCall, call["id"])
        assert row is not None and row.status == "TARGET" and row.r is not None and row.r > 0
    assert "Target hit" in sent[-1]["text"] and sent[-1]["reply_to"] == 101


def test_calls_reach_the_friend_after_shadow_mode(
    ready: TestClient, sent: list[dict[str, Any]]
) -> None:
    ready.post("/api/fno/strategies/test_up/alerts", json={"on": True})
    ready.post("/api/fno/calls/shadow", json={"on": False})
    friend = friend_of(ready)
    assert friend.post("/api/fno/calls/pause", json={"on": True}).json()["paused"] is True
    ready.post(RUN, json={}, headers=AUTH)
    assert [m["chat"] for m in sent] == [11]  # the friend paused today
    [call] = friend.get("/api/fno/calls").json()["calls"]
    mine = call["mine"]
    assert mine["lots"] == 0 and mine["skip"] == "paused" and mine["order_id"] is None
    assert "TEST" not in sent[0]["text"]


def test_telegram_pause_button_and_commands(
    ready: TestClient, sent: list[dict[str, Any]], session_factory: sessionmaker[Session]
) -> None:
    with session_factory() as db:
        assert bot.tap(db, 22, "fc:pause").startswith("Calls paused")
        assert bot.tap(db, 999, "fc:pause") == "This chat is not linked to Trade-Lab."
        friend = db.scalar(select(User).where(User.client_code == "FRIEND2"))
        assert friend is not None and calls.paused(db, friend.id, DAY)
        assert bot.command(db, 22, "/resume") is True
        assert not calls.paused(db, friend.id, DAY)
        assert bot.command(db, 22, "/other") is False


def test_no_owner_login_sends_one_notice(
    ready: TestClient,
    sent: list[dict[str, Any]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    ready.post("/api/fno/strategies/test_up/alerts", json={"on": True})
    monkeypatch.setattr(routes, "owner_client", lambda db, angel: None)
    for _ in range(2):
        assert ready.post(RUN, json={}, headers=AUTH).json()["note"] == "no session"
    assert len(sent) == 1 and "No owner Angel login" in sent[0]["text"]


def test_auto_paper_trade_switch_per_user(
    ready: TestClient, sent: list[Any], session_factory: sessionmaker[Session]
) -> None:
    passed(session_factory)
    friend = friend_of(ready)
    assert (
        ready.post("/api/fno/calls/auto", json={"strategy": "nope", "on": True}).status_code == 404
    )
    on = ready.post("/api/fno/calls/auto", json={"strategy": "test_up", "on": True}).json()
    assert on["auto"] == ["test_up"]
    # the friend's own switch is separate
    assert friend.get("/api/fno/calls").json()["auto"] == []
    assert ready.post(RUN, json={}, headers=AUTH).json()["made"] == 1
    [call] = ready.get("/api/fno/calls").json()["calls"]
    # bought at once in the owner's paper wallet, marked auto; no Telegram (alerts off)
    assert call["mine"]["auto"] is True and call["mine"]["order_id"] is not None and sent == []
    [trip] = ready.get("/api/fno/paper/journal").json()["trips"]
    assert trip["call"] == "Test up"
    # the target closes the call: "would" = (exit - entry) x lots x lot size
    ready.post(RUN, json={"tick": call["target_level"]}, headers=AUTH)
    [done] = ready.get("/api/fno/calls").json()["calls"]
    lots, size = done["mine"]["lots"], 65
    with session_factory() as db:
        row = db.get(FnoCall, done["id"])
        assert row is not None
        size = row.lot_size
    want = (D(done["exit_price"]) - D(done["entry"])) * lots * size
    assert D(done["would"]) == want.quantize(D("0.01")) and D(done["would"]) > 0
    off = ready.post("/api/fno/calls/auto", json={"strategy": "test_up", "on": False}).json()
    assert off["auto"] == []


def test_a_closed_call_shows_its_result_at_2_lots(
    ready: TestClient, sent: list[dict[str, Any]]
) -> None:
    ready.post("/api/fno/strategies/test_up/alerts", json={"on": True})
    ready.post(RUN, json={}, headers=AUTH)
    [call] = ready.get("/api/fno/calls").json()["calls"]
    assert call["small"] is None and call["token"] == CE
    ready.post(RUN, json={"tick": call["stop_level"]}, headers=AUTH)
    [done] = ready.get("/api/fno/calls").json()["calls"]
    assert done["status"] == "STOP"
    want = (D(done["exit_price"]) - D(done["entry"])) * 2 * done["lot_size"]
    assert D(done["small"]) == want < 0
    [h] = ready.get(f"/api/fno/calls/history?from={DAY}&to={DAY}").json()["items"]
    assert h["kind"] == "call" and h["status"] == "STOP" and D(h["small"]) == want
    assert [x["name"] for x in h["strategies"]] == ["Test up"] and h["test"] is True
    assert h["exit_price"] == done["exit_price"] and h["exit_ts"] == done["exit_ts"]
