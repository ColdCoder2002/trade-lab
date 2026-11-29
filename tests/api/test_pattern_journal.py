"""Journal → Candlestick API: signals with their 4 trades, and one trade day by day."""

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker

from backend.services import pattern_journal
from tests.helpers import OWNER
from tests.services.test_pattern_journal import N, hit, seed


def test_signals_trades_and_days(
    client: TestClient, session_factory: sessionmaker[Session]
) -> None:
    assert client.get("/api/journal/patterns").status_code == 401
    client.post("/api/auth/login", json=OWNER)
    empty = client.get("/api/journal/patterns").json()
    assert empty["signals"] == [] and empty["started"] is None
    assert [a["code"] for a in empty["approaches"]] == ["A1", "A2", "B1", "B2"]

    days = seed(session_factory)
    with session_factory() as db:
        db.add_all([hit(days[390]), hit(days[N - 1])])
        db.commit()
        pattern_journal.run(db, None, 50)

    body = client.get("/api/journal/patterns").json()
    assert body["started"] == days[390].isoformat()
    newest, old = body["signals"]
    assert newest["formed"] == days[N - 1].isoformat() and old["formed"] == days[390].isoformat()
    assert old["symbol"] == "RELIANCE" and old["name"] == "Reliance Industries Ltd."
    assert old["pattern_name"] == "Hammer" and old["rank"] in (1, 2) and old["edge_trades"] >= 30
    a1 = old["trades"]["A1"]
    assert a1["status"] == "target" and a1["entry_day"] == days[391].isoformat()
    assert a1["qty"] * a1["entry"] <= 100_000 and a1["net"] == round(a1["gross"] - a1["cost"], 2)
    assert a1["net_rs"] > 0 and a1["high"] >= a1["entry"] and a1["exit_by"] is not None
    # formed on the last candle: waiting; buy above the pattern's high within 2 days
    assert {t["status"] for t in newest["trades"].values()} == {"waiting"}
    assert newest["buy_above"] is not None and newest["buy_until"] > newest["formed"]

    rows = client.get(f"/api/journal/patterns/{old['id']}/days", params={"code": "A1"}).json()
    assert rows[0]["day"] == a1["entry_day"] and rows[-1]["day"] == a1["exit_day"]
    assert rows[-1]["close"] == a1["exit"]
    assert round(sum(r["day_rs"] for r in rows), 2) == rows[-1]["total_rs"]
    assert client.get("/api/journal/patterns/999/days", params={"code": "A1"}).status_code == 404


def test_week_card(client: TestClient, session_factory: sessionmaker[Session]) -> None:
    from datetime import date as d
    from datetime import timedelta

    client.post("/api/auth/login", json=OWNER)
    days = seed(session_factory)
    with session_factory() as db:
        db.add_all([hit(days[390])])
        db.commit()
        pattern_journal.run(db, None, 50)
    a1 = client.get("/api/journal/patterns").json()["signals"][0]["trades"]["A1"]
    exit_day = d.fromisoformat(a1["exit_day"])
    monday = exit_day - timedelta(days=exit_day.weekday())
    w = client.get(
        "/api/journal/patterns/week", params={"code": "A1", "monday": monday.isoformat()}
    ).json()
    assert w["start"] == monday.isoformat() and len(w["days"]) == 5
    assert [c["symbol"] for c in w["closed"]] == ["RELIANCE"] and w["won"] == 1
    assert w["closed"][0]["pattern_name"] == "Hammer" and w["booked"] > 0
    assert w["prev"] == (monday - timedelta(days=7)).isoformat() and set(w["ways"]) == {
        "A1",
        "A2",
        "B1",
        "B2",
    }
    assert client.get("/api/journal/patterns/week", params={"code": "Z9"}).status_code == 400
