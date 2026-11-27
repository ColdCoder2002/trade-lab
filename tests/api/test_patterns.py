"""Patterns API: catalog and a stock's pattern track record."""

from datetime import date, timedelta
from decimal import Decimal

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker

from backend.services import candles
from tests.helpers import OWNER
from tests.services.test_journal import bar, trading_days


def history(n: int) -> list:  # type: ignore[type-arg]
    """A zig-zag: falls of 6 candles, then a hammer, then a rise; repeated."""
    out = []
    price = 500.0
    days = trading_days(date.today() - timedelta(days=int(n * 1.5)), n)
    for k, d in enumerate(days):
        phase = k % 12
        if phase < 6:
            o, c = price, price - 6
            out.append(bar(d, o, o + 1, c - 1, c))
            price = c
        elif phase == 6:  # hammer: small body on top, long lower shadow
            out.append(bar(d, price, price + 0.5, price - 12, price + 0.3))
        else:
            o, c = price, price + 6
            out.append(bar(d, o, c + 1, o - 1, c))
            price = c
    return out


def test_catalog_and_backtest(client: TestClient, session_factory: sessionmaker[Session]) -> None:
    assert client.get("/api/patterns").status_code == 401
    client.post("/api/auth/login", json=OWNER)
    cat = client.get("/api/patterns").json()
    assert len(cat) >= 60 and {"id", "name", "side", "shape", "about"} <= set(cat[0])
    with session_factory() as db:
        candles.save(db, "2885", "1d", history(400))
        db.commit()
    body = {"symbol": "RELIANCE", "patterns": ["hammer"], "hold": 3, "years": 2}
    res = client.post("/api/patterns/backtest", json=body).json()
    assert res["symbol"] == "RELIANCE" and res["candles"] and res["occurrences"]
    s = res["stats"][0]
    assert s["pattern"] == "hammer" and s["seen"] >= 20 and s["trades"] >= 20
    assert s["win_rate"] > 50  # in this zig-zag the hammer comes right before each rise
    assert all(o["pattern"] == "hammer" for o in res["occurrences"])
    bad = client.post("/api/patterns/backtest", json=body | {"patterns": ["nope"]})
    assert bad.status_code == 400
    stop = client.post("/api/patterns/backtest", json=body | {"target_value": 1}).json()
    st = stop["stats"][0]
    assert st["targets"] + st["stops"] > 0
    m = st["money"]
    assert m["trades"] == st["trades"] and m["wins"] + m["losses"] == m["trades"]
    assert Decimal(m["net"]) == Decimal(m["gross_profit"]) + Decimal(m["gross_loss"])
    traded = [o["trade"] for o in stop["occurrences"] if o["trade"]]
    first = traded[0]
    assert first["qty"] > 0 and first["stop"] < first["entry"] and first["r"] is not None
    assert Decimal(first["charges"]["total"]) > 0
    bare = client.post(
        "/api/patterns/backtest", json=body | {"sl": "none", "target": "none"}
    ).json()
    assert bare["stats"][0]["time_exits"] == bare["stats"][0]["trades"]
    bad_sl = client.post("/api/patterns/backtest", json=body | {"sl": "magic"})
    assert bad_sl.status_code == 422


def test_screener_and_chart_marks(
    client: TestClient, session_factory: sessionmaker[Session]
) -> None:
    from backend.db.models import PatternHit

    client.post("/api/auth/login", json=OWNER)
    assert client.get("/api/patterns/today").json() == {"day": None, "rows": []}
    with session_factory() as db:
        candles.save(db, "2885", "1d", history(300))
        db.add(
            PatternHit(
                day=date(2026, 11, 26),
                token="2885",  # noqa: S106 (instrument token, not a secret)
                pattern="hammer",
                side="bull",
                state="triggered",
            )
        )
        db.commit()
    today = client.get("/api/patterns/today", params={"side": "bull"}).json()
    assert today["day"] == "2026-11-26"
    assert today["rows"][0] | {"industry": ""} == {
        "symbol": "RELIANCE",
        "name": "Reliance Industries Ltd.",
        "industry": "",
        "pattern": "hammer",
        "pattern_name": "Hammer",
        "side": "bull",
        "state": "triggered",
    }
    assert client.get("/api/patterns/today", params={"side": "bear"}).json()["rows"] == []
    marks = client.get("/api/patterns/marks", params={"symbol": "RELIANCE"}).json()
    assert any(m["pattern"] == "hammer" and m["side"] == "bull" for m in marks)
