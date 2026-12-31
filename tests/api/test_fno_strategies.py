"""Strategy report cards and Replay calls: login required, read from fno_backtests only,
"not run" / "outdated" status, trades of one day across strategies."""

import json
from collections import Counter
from datetime import date

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker

from backend.db.models import FnoBacktest
from backend.fno.backtest import store
from backend.fno.strategies import BY_KEY
from tests.fno.backtest.test_report import trade

OWNER = {"client_code": "OWNER1", "mpin": "1111", "totp": "123456"}


def _seed(session_factory: sessionmaker[Session]) -> None:
    store.clear_cache()
    ts = [trade(date(2023, 2, 1), "1.5", 1), trade(date(2025, 3, 4), "-1", 2)]
    ts += [trade(date(2025, 3, 4), "2", 3)]
    with session_factory() as db:
        store.save(db, BY_KEY["orb"], ts, Counter({"too_risky": 2}), [date(2023, 2, 1)])
        store.save(db, BY_KEY["sweep"], ts[:1], Counter(), [date(2023, 2, 1)])
        row = db.get(FnoBacktest, "sweep")
        assert row is not None
        row.version = 0  # an older rule
        db.commit()


def test_needs_login(client: TestClient) -> None:
    assert client.get("/api/fno/strategies").status_code == 401
    assert client.get("/api/fno/sim/calls", params={"date": "2025-03-04"}).status_code == 401


def test_cards(client: TestClient, session_factory: sessionmaker[Session]) -> None:
    _seed(session_factory)
    client.post("/api/auth/login", json=OWNER)
    items = {c["key"]: c for c in client.get("/api/fno/strategies").json()["items"]}
    assert len(items) == 42
    orb = items["orb"]
    assert orb["status"] == "ok" and orb["passed"] is False
    assert not any(c["alerts"] for c in items.values())  # all watch only until switched on
    assert orb["train"]["trades"] == 1 and orb["test"]["trades"] == 2
    assert orb["test"]["avg_r"] == "0.50" and orb["skipped"] == {"too_risky": 2}
    assert "Only 2 test trades (need 40)" in orb["reasons"]
    ticks = {k["label"]: k["ok"] for k in orb["checks"]}
    assert ticks["Profit in 2021-24"] and ticks["Profit in 2025 on"]
    assert not ticks["Test trades"] and len(ticks) == 6
    assert items["sweep"]["status"] == "outdated"
    assert items["rejection"]["status"] == "not_run" and items["rejection"]["train"] is None
    # leaderboard: 2 test trades = luck; outdated / not run = untested; every one has a group
    assert orb["tier"] == "few" and items["sweep"]["tier"] == "untested"
    assert items["rejection"]["tier"] == "untested"
    assert {c["group"] for c in items.values()} == {
        "Breakouts",
        "Trend",
        "Reversal",
        "Patterns",
        "Straddle",
    }


def test_trades_and_replay_calls(
    client: TestClient, session_factory: sessionmaker[Session]
) -> None:
    _seed(session_factory)
    client.post("/api/auth/login", json=OWNER)
    got = client.get("/api/fno/strategies/orb/trades").json()["trades"]
    assert [t["r"] for t in got] == ["1.5", "-1", "2"]
    assert client.get("/api/fno/strategies/nope/trades").status_code == 404
    calls = client.get("/api/fno/sim/calls", params={"date": "2025-03-04"}).json()["calls"]
    assert [(c["strategy"], c["r"]) for c in calls] == [("orb", "-1"), ("orb", "2")]
    assert calls[0]["name"] == "Opening range breakout"
    none = client.get("/api/fno/sim/calls", params={"date": "2024-01-01"}).json()
    assert none["calls"] == []


def test_card_shows_the_owners_switch(
    client: TestClient, session_factory: sessionmaker[Session]
) -> None:
    _seed(session_factory)
    client.post("/api/auth/login", json=OWNER)
    assert client.post("/api/fno/strategies/orb/alerts", json={"on": True}).status_code == 200
    items = {c["key"]: c for c in client.get("/api/fno/strategies").json()["items"]}
    assert items["orb"]["alerts"] is True and items["sweep"]["alerts"] is False


def test_leaderboard_never_reads_the_trades(
    client: TestClient, session_factory: sessionmaker[Session]
) -> None:
    """Everything comes from the card: a broken trades column must not matter."""
    _seed(session_factory)
    with session_factory() as db:
        row = db.get(FnoBacktest, "orb")
        assert row is not None
        row.trades = b"not zlib"
        db.commit()
    client.post("/api/auth/login", json=OWNER)
    orb = next(c for c in client.get("/api/fno/strategies").json()["items"] if c["key"] == "orb")
    assert orb["test"]["trades"] == 2 and orb["years"]["2025"]["pnl"] == "5000.00"


def test_trades_are_kept_until_the_backtest_runs_again(
    session_factory: sessionmaker[Session],
) -> None:
    _seed(session_factory)
    with session_factory() as db:
        assert len(store.trades_by_key(db, ["orb"])["orb"]) == 3
        row = db.get(FnoBacktest, "orb")
        assert row is not None
        row.trades = b"not zlib"  # same ran_at: the kept copy is used, the column is not read
        db.commit()
        assert len(store.trades_by_key(db)["orb"]) == 3
        store.save(
            db, BY_KEY["orb"], [trade(date(2023, 2, 1), "1", 1)], Counter(), [date(2023, 2, 1)]
        )
        assert len(store.trades_by_key(db, ["orb"])["orb"]) == 1  # a new run is read again


def test_each_test_year_has_its_own_money(
    client: TestClient, session_factory: sessionmaker[Session]
) -> None:
    orb = BY_KEY["orb"]
    ts = [
        trade(date(2023, 2, 1), "1.5", 1),
        trade(date(2025, 3, 4), "-1", 2),
        trade(date(2025, 3, 4), "2", 3),
        trade(date(2027, 1, 1), "1", 4),
    ]
    with session_factory() as db:
        store.save(db, orb, ts, Counter(), [t.day for t in ts])
    client.post("/api/auth/login", json=OWNER)
    items = {c["key"]: c for c in client.get("/api/fno/strategies").json()["items"]}
    years = items["orb"]["years"]
    assert set(years) == {"2025", "2027"}  # the train years and an empty one are left out
    y = years["2025"]  # lost 5,000, then made 10,000
    assert (y["trades"], y["wins"], y["pnl"]) == (2, 1, "5000.00")
    assert (y["avg_win"], y["avg_loss"], y["worst_fall"]) == ("10000.00", "-5000.00", "5000.00")
    assert y["avg_used"] == "6500.00" and years["2027"]["pnl"] == "5000.00"
    assert y["by_trend"] == {"forming": {"trades": 2, "wins": 1, "pnl": "5000.00"}}
    assert items["rejection"]["years"] == {}
    with session_factory() as db:  # a card saved before these figures
        row = db.get(FnoBacktest, "orb")
        assert row is not None
        c = json.loads(row.card)
        del c["years"]
        row.card = json.dumps(c)
        db.commit()
    got = {c["key"]: c for c in client.get("/api/fno/strategies").json()["items"]}
    assert got["orb"]["years"] == {}
    with session_factory() as db:  # the next nightly run adds them, new day or not
        assert store.append(db, orb, [], Counter({"too_risky": 1}), [])
        row = db.get(FnoBacktest, "orb")
        assert row is not None and row.days == 4 and row.last_day == date(2027, 1, 1)
        assert row.skipped == "{}"
    got = {c["key"]: c for c in client.get("/api/fno/strategies").json()["items"]}
    assert got["orb"]["years"] == years


def test_append_adds_only_newer_days(session_factory: sessionmaker[Session]) -> None:
    """Adding day by day gives the same result as one full run."""
    store.clear_cache()
    orb, d1, d2 = BY_KEY["orb"], date(2025, 3, 4), date(2025, 3, 5)
    old, new = [trade(d1, "1", 1)], [trade(d2, "-1", 1)]
    with session_factory() as db:
        assert store.append(db, orb, new, Counter(), [d2]) is False  # nothing to add to
        store.save(db, orb, old, Counter({"too_risky": 1}), [d1])
        assert store.append(db, orb, old + new, Counter({"too_risky": 2}), [d1, d2])
        row = store.card_rows(db)["orb"]
        assert (row.days, row.last_day, row.skipped) == (2, d2, {"too_risky": 3})
        added, trades = row.card, store.trades_by_key(db)["orb"]
        assert store.append(db, orb, new, Counter(), [d2])  # run twice: no change
        assert store.trades_by_key(db)["orb"] == trades and len(trades) == 2
        full = store.save(db, orb, old + new, Counter(), [d1, d2])
        assert json.loads(full.card) == added
        full.version = 0
        db.commit()
        assert store.append(db, orb, new, Counter(), [date(2025, 3, 6)]) is False  # rule changed


def test_switch_testing_and_auto_buy(
    client: TestClient, session_factory: sessionmaker[Session]
) -> None:
    _seed(session_factory)
    url = "/api/fno/calls/testing"
    assert client.post(url, json={"on": False}).status_code == 401
    client.post("/api/auth/login", json=OWNER)

    def flags(field: str) -> set[str]:
        got = client.get("/api/fno/strategies").json()["items"]
        return {c["key"] for c in got if c[field]}

    assert len(flags("testing")) == 42 and flags("auto") == set()
    assert client.post(url, json={"strategy": "orb", "on": False}).json() == {"off": ["orb"]}
    assert len(flags("testing")) == 41
    assert len(client.post(url, json={"on": False}).json()["off"]) == 42
    assert client.post(url, json={"strategy": "orb", "on": True}).status_code == 200
    assert flags("testing") == {"orb"}
    client.post("/api/fno/calls/auto", json={"strategy": "orb", "on": True})
    assert flags("auto") == {"orb"}
    assert client.post(url, json={"on": True}).json() == {"off": []}
    assert client.post(url, json={"strategy": "nope", "on": True}).status_code == 404
