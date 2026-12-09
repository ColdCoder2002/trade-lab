"""Patterns API: catalog and a stock's pattern track record."""

from datetime import date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker

from backend.services import candles, series
from tests.conftest import FakeAngel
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
    body = {"symbol": "RELIANCE", "patterns": ["hammer"], "years": 2}
    res = client.post("/api/patterns/backtest", json=body).json()
    assert res["symbol"] == "RELIANCE" and res["candles"] and res["occurrences"]
    # one record per approach (A1 / A2 / B1 / B2), Telegram alerts on B1
    assert set(res["stats"]) == {"A1", "A2", "B1", "B2"}
    assert [(a["code"], a["alerts"]) for a in res["approaches"]] == [
        ("A1", False),
        ("A2", False),
        ("B1", True),
        ("B2", False),
    ]
    assert res["min_target_r"] == 1.5
    s = res["stats"]["B1"][0]
    assert s["pattern"] == "hammer" and s["seen"] >= 20 and s["trades"] >= 10
    assert s["win_rate"] is not None
    assert all(o["pattern"] == "hammer" for o in res["occurrences"])
    bad = client.post("/api/patterns/backtest", json=body | {"patterns": ["nope"]})
    assert bad.status_code == 400
    assert s["wins"] + s["losses"] == s["trades"] and s["up_after"] + s["down_after"] > 0
    for code in ("A1", "B1"):
        traded = [o["by"][code]["trade"] for o in res["occurrences"] if o["by"][code]["trade"]]
        first = traded[0]
        # stop under the pattern's low, target above the entry, charges taken off
        assert first["stop"] < first["entry"] < first["target"]
        assert first["outcome"] in ("target", "stop", "time", "open")
        assert first["ret"] < first["gross"]
    trailed = [o["by"]["B2"]["trade"] for o in res["occurrences"] if o["by"]["B2"]["trade"]]
    assert trailed and all(t["target"] is None for t in trailed)
    assert all(o["after"] is not None for o in res["occurrences"][:-1])
    # every appearance carries its confirmations (no delivery or Nifty data here: no data)
    late = res["occurrences"][-1]["checks"]
    assert len(late["ok"]) == 7 and late["dma"] is not None and late["delivery"] is None
    assert late["ok"][1] is None and late["ok"][6] is None and res["limits"]["level_pct"] == 3.0
    assert client.post("/api/patterns/backtest", json=body | {"years": 20}).status_code == 422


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
    # every mark carries what the alert rule (B1) made of it, so the chart card needs no other
    # call; bearish patterns are shown, not traded
    assert any(m["trade"] for m in marks)
    for m in marks:
        if m["side"] == "neutral":
            assert m["trade"] is None and m["skipped"] == "neutral"
        if m["side"] == "bear":
            assert m["trade"] is None and m["skipped"] == "bearish"
        if m["trade"]:
            tr = m["trade"]
            assert tr["stop"] < tr["entry"] < tr["target"]
            assert tr["outcome"] in {"target", "stop", "time", "open"}
        if m["skipped"] == "too_close":
            assert m["target_gap"] is not None and m["target_gap"] < 1.5
    assert all(m["record"] for m in marks)
    # other timeframes: marks from the stored candles of that timeframe, no track record
    weekly = client.get("/api/patterns/marks", params={"symbol": "RELIANCE", "interval": "1w"})
    assert weekly.status_code == 200
    assert all(not m["record"] and m["trade"] is None for m in weekly.json())
    hourly = client.get("/api/patterns/marks", params={"symbol": "RELIANCE", "interval": "1h"})
    assert hourly.json() == []  # no hourly candles stored for it
    bad = client.get("/api/patterns/marks", params={"symbol": "RELIANCE", "interval": "5m"})
    assert bad.status_code == 422


def _falling_tail(end: date, n: int = 30) -> list[series.Bar]:
    """n falling daily candles ending the trading day before `end`."""
    days = trading_days(end - timedelta(days=int(n * 1.6) + 5), n + 1)
    days = [d for d in days if d < end][-n:]
    out, price = [], 600.0
    for d in days:
        out.append(bar(d, price, price + 1, price - 7, price - 6))
        price -= 6
    return out


def test_live_patterns_forming_then_formed_then_nightly(
    client: TestClient,
    session_factory: sessionmaker[Session],
    fake_angel: FakeAngel,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from backend.api.routes import patterns as route
    from backend.db.models import PatternHit
    from backend.services import instruments
    from backend.services.pattern_scan import TAIL

    today = date(2026, 11, 27)  # a Friday session
    with session_factory() as db:
        instruments.replace_master(
            db,
            [
                instruments.MasterItem("2885", "RELIANCE", "Reliance Industries Ltd.", "EQ", "Oil"),
                instruments.MasterItem(
                    "11536", "TCS", "Tata Consultancy Services Ltd.", "EQ", "IT"
                ),
            ],
            {"NIFTY500": ["RELIANCE", "TCS"]},
        )
        tail = _falling_tail(today)
        candles.save(db, "2885", TAIL, tail)  # TCS has no tail yet: skipped
        db.add(
            PatternHit(
                day=date(2026, 11, 26),
                token="11536",  # noqa: S106 (instrument token)
                pattern="doji",
                side="neutral",
                state="confirmed",
            )
        )
        db.commit()
    p = tail[-1].c / 100
    # today's live candle: a hammer at the bottom of the fall
    fake_angel.quotes["2885"] = {
        "open": p,
        "high": p + 0.5,
        "low": p - 14,
        "ltp": p + 0.3,
        "close": p,
    }
    client.post("/api/auth/login", json=OWNER)
    route._live_cache.clear()

    def at(h: int, m: int) -> None:
        monkeypatch.setattr(route, "_now", lambda: datetime(2026, 11, 27, h, m, tzinfo=route.IST))
        route._live_cache.clear()

    at(11, 0)
    body = client.get("/api/patterns/live").json()
    assert body["market_open"] is True and body["days"][:2] == ["2026-11-27", "2026-11-26"]
    forming = [r for r in body["rows"] if r["state"] == "forming"]
    assert any(r["symbol"] == "RELIANCE" and r["pattern"] == "hammer" for r in forming)
    assert {r["day"] for r in forming} == {"2026-11-27"}
    old = [r for r in body["rows"] if r["day"] == "2026-11-26"]
    assert old == [old[0]] and old[0]["symbol"] == "TCS" and old[0]["state"] == "confirmed"
    mini = body["mini"]["RELIANCE"]  # the row's small chart: the last stored daily candles
    assert len(mini) == route.MINI_BARS and mini[-1]["c"] == p
    assert mini[-1]["t"] < "2026-11-27" and body["mini"]["TCS"] == []

    at(16, 0)  # closed, nightly not run yet: today's candle is done
    body = client.get("/api/patterns/live").json()
    assert body["market_open"] is False
    assert {r["state"] for r in body["rows"] if r["day"] == "2026-11-27"} == {"formed"}

    with session_factory() as db:  # the nightly scan ran for today: no more live quotes
        db.add(
            PatternHit(day=today, token="2885", pattern="hammer", side="bull", state="confirmed")  # noqa: S106
        )
        db.commit()
    calls = len(fake_angel.calls)
    body = client.get("/api/patterns/live").json()
    assert len(fake_angel.calls) == calls
    assert {r["state"] for r in body["rows"]} == {"confirmed"}

    at(8, 0)  # before the open: only the stored scans
    with session_factory() as db:
        db.query(PatternHit).filter(PatternHit.day == today).delete()
        db.commit()
    body = client.get("/api/patterns/live").json()
    assert body["days"] == ["2026-11-26"] and len(fake_angel.calls) == calls


def test_nightly_save_keeps_a_candle_tail() -> None:
    from backend.services import pattern_scan

    assert pattern_scan.TAIL_BARS >= pattern_scan.LOOKBACK


def test_live_rows_carry_cap_watchlist_and_formed_day(
    client: TestClient, session_factory: sessionmaker[Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    from backend.analytics.patterns.confirm import Values
    from backend.api.routes import patterns as route
    from backend.db.models import PatternHit
    from backend.services import instruments

    with session_factory() as db:
        instruments.replace_master(
            db,
            [
                instruments.MasterItem("2885", "RELIANCE", "Reliance Industries Ltd.", "EQ", "Oil"),
                instruments.MasterItem(
                    "11536", "TCS", "Tata Consultancy Services Ltd.", "EQ", "IT"
                ),
                instruments.MasterItem("380", "BBTC", "The Bombay Burmah", "EQ", ""),
            ],
            {"NIFTY500": ["RELIANCE", "TCS"], "NIFTY50": ["RELIANCE"], "NIFTYMID150": ["TCS"]},
        )
        db.add_all(
            [
                PatternHit(
                    day=date(2026, 11, 27),
                    token="2885",  # noqa: S106 (instrument token)
                    pattern="hammer",
                    side="bull",
                    state="triggered",
                    checks=Values(volume=2.0, rsi=35.0, close=10.0, dma=11.0).dumps(),
                ),
                PatternHit(
                    day=date(2026, 11, 27),
                    token="11536",  # noqa: S106 (instrument token)
                    pattern="doji",
                    side="neutral",
                    state="confirmed",
                ),
            ]
        )
        db.commit()
    with session_factory() as db:  # the weekly job found the hammer is RELIANCE's best pattern
        from backend.analytics.patterns.edge import Edge, EdgeSet
        from backend.db.models import PatternEdge
        from backend.services.pattern_edges import dumps

        best = Edge("hammer", 12, 9, 3.1, 5.2, -2.4, 2.9, 5, 2.2, 2.6, (), 10.7, rank=1)
        data = dumps(EdgeSet(0.5, 900, [best]))
        db.add(PatternEdge(token="2885", data=data, first_ts=0, last_ts=1))  # noqa: S106
        db.commit()
    client.post("/api/auth/login", json=OWNER)
    wl = client.get("/api/watchlists").json()[0]
    for s in ("RELIANCE", "BBTC"):
        client.post(f"/api/watchlists/{wl['id']}/items", json={"symbol": s})
    monkeypatch.setattr(
        route, "_now", lambda: datetime(2026, 11, 28, 10, 0, tzinfo=route.IST)
    )  # Saturday
    body = client.get("/api/patterns/live").json()
    rows = {r["symbol"]: r for r in body["rows"]}
    assert (rows["RELIANCE"]["cap"], rows["RELIANCE"]["watch"]) == ("large", True)
    assert (rows["RELIANCE"]["day"], rows["RELIANCE"]["formed"]) == ("2026-11-27", "2026-11-26")
    assert (rows["TCS"]["cap"], rows["TCS"]["watch"], rows["TCS"]["formed"]) == (
        "mid",
        False,
        "2026-11-27",
    )
    assert body["watch_outside"] == 1  # BBTC is watched but not scanned
    ck = rows["RELIANCE"]["checks"]  # read back with today's limits: below its 200 DMA
    assert (ck["n"], ck["volume"]) == (2, 2.0)
    assert ck["ok"] == [True, None, None, False, None, True, None]
    assert rows["TCS"]["checks"] is None and body["limits"]["volume_x"] == 1.5
    # the stock's top pattern carries its record; others none
    e = rows["RELIANCE"]["edge"]
    assert (e["rank"], e["trades"], e["avg"], e["win_rate"]) == (1, 12, 3.1, 75.0)
    assert rows["TCS"]["edge"] is None


def test_live_lists_weekly_patterns_with_weekly_mini_candles(
    client: TestClient, session_factory: sessionmaker[Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    from backend.api.routes import patterns as route
    from backend.db.models import PatternWeekHit
    from backend.services import instruments
    from backend.services.pattern_scan import TAIL

    week = date(2026, 11, 30)
    with session_factory() as db:
        instruments.replace_master(
            db,
            [instruments.MasterItem("2885", "RELIANCE", "Reliance Industries Ltd.", "EQ", "Oil")],
            {"NIFTY500": ["RELIANCE"]},
        )
        candles.save(
            db,
            "2885",
            TAIL,
            [bar(d, 100, 102, 98, 101) for d in trading_days(week - timedelta(days=60), 45)],
        )
        db.add_all(
            [
                PatternWeekHit(
                    token="2885",  # noqa: S106 (instrument token)
                    week=week,
                    pattern="hammer",
                    side="bull",
                    state="triggered",
                    formed=date(2026, 11, 23),
                ),
                PatternWeekHit(
                    token="2885",  # noqa: S106 (instrument token)
                    week=week - timedelta(days=7),
                    pattern="doji",
                    side="neutral",
                    state="confirmed",
                    formed=week - timedelta(days=7),
                ),
                PatternWeekHit(
                    token="2885",  # noqa: S106 (instrument token)
                    week=week - timedelta(days=14),
                    pattern="doji",
                    side="neutral",
                    state="confirmed",
                    formed=week - timedelta(days=14),
                ),
            ]
        )
        db.commit()
    client.post("/api/auth/login", json=OWNER)
    monkeypatch.setattr(route, "_now", lambda: datetime(2026, 12, 5, 10, 0, tzinfo=route.IST))
    body = client.get("/api/patterns/live").json()
    weekly = [r for r in body["rows"] if r["tf"] == "1w"]
    assert [(r["pattern"], r["day"], r["formed"]) for r in weekly] == [
        ("hammer", "2026-11-30", "2026-11-23"),
        ("doji", "2026-11-23", "2026-11-23"),
    ]  # the last 2 scanned weeks
    assert all(r["edge"] is None and r["checks"] is None for r in weekly)
    mini = body["mini_week"]["RELIANCE"]
    assert len(mini) == route.MINI_BARS and len({m["t"] for m in mini}) == route.MINI_BARS
    assert all(date.fromisoformat(m["t"]).weekday() == 0 for m in mini)  # one candle a week
