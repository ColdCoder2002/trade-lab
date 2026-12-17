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
    assert len(items) == 40
    orb = items["orb"]
    assert orb["status"] == "ok" and orb["passed"] is False
    assert not any(c["alerts"] for c in items.values())  # all watch only until switched on
    assert orb["train"]["trades"] == 1 and orb["test"]["trades"] == 2
    assert orb["test"]["avg_r"] == "0.50" and orb["skipped"] == {"too_risky": 2}
    assert "Only 2 test trades (need 40)" in orb["reasons"]
    ticks = {k["label"]: k["ok"] for k in orb["checks"]}
    assert ticks["Profit in 2021-24"] and ticks["Profit in 2025 on"]
    assert not ticks["Test trades"] and len(ticks) == 6
    assert orb["curve"] == [0.0, 1.5, 0.5, 2.5] and orb["split"] == 1
    assert items["sweep"]["status"] == "outdated"
    assert items["rejection"]["status"] == "not_run" and items["rejection"]["train"] is None
    assert set(orb["by_trend"]) == {"with", "against", "range", "forming"}
    assert orb["by_trend"]["forming"]["test"]["trades"] == 2  # the test trades carry no day type
    # leaderboard: 2 test trades = luck; outdated / not run = untested; every one has a group
    assert orb["tier"] == "few" and items["sweep"]["tier"] == "untested"
    assert items["rejection"]["tier"] == "untested"
    assert {c["group"] for c in items.values()} == {"Breakouts", "Trend", "Reversal", "Patterns"}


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
    """The curve comes from the card: a broken trades column must not matter."""
    _seed(session_factory)
    with session_factory() as db:
        row = db.get(FnoBacktest, "orb")
        assert row is not None
        row.trades = b"not zlib"
        db.commit()
    client.post("/api/auth/login", json=OWNER)
    orb = next(c for c in client.get("/api/fno/strategies").json()["items"] if c["key"] == "orb")
    assert orb["curve"] == [0.0, 1.5, 0.5, 2.5] and orb["split"] == 1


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


def test_add_curves_fills_old_cards(session_factory: sessionmaker[Session]) -> None:
    _seed(session_factory)
    with session_factory() as db:
        row = db.get(FnoBacktest, "orb")
        assert row is not None
        card = json.loads(row.card)
        del card["curve"], card["split"]
        row.card = json.dumps(card)
        db.commit()
        assert store.add_curves(db) == 1
        assert store.card_rows(db)["orb"].card["curve"] == [0.0, 1.5, 0.5, 2.5]
        assert store.add_curves(db) == 0
