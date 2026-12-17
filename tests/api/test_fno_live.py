import json
from datetime import date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event
from sqlalchemy.orm import Session, sessionmaker

from backend.db.models import FnoSeries
from backend.fno.data import points
from backend.fno.live import charts
from backend.integrations import angel
from backend.services import series
from tests.conftest import FakeAngel
from tests.fno.helpers import chain, five_min_rows, master_row

IST = ZoneInfo("Asia/Kolkata")
SECRET = "s" * 40
OWNER = {"client_code": "OWNER1", "mpin": "1111", "totp": "123456"}
FRIEND = {"client_code": "FRIEND2", "mpin": "2222", "totp": "654321", "api_key": "friendKey22"}
LIVE = "/api/fno/live"
SOON = date.today() + timedelta(days=7)
LATER = SOON + timedelta(days=7)
NIFTY, VIX = "99926000", "99926017"


@pytest.fixture(autouse=True)
def _secret(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CRON_SECRET", SECRET)


def upload(client: TestClient) -> None:
    rows = [
        master_row("901", "FUT", SOON + timedelta(days=20)),
        *chain(SOON, range(25000, 27050, 50), 1000),  # tokens 1000.. (CE even, PE odd)
        *chain(LATER, range(25000, 27050, 50), 2000),
    ]
    auth = {"Authorization": f"Bearer {SECRET}"}
    res = client.post("/api/cron/fno/contracts", json={"rows": rows}, headers=auth)
    assert res.status_code == 200


@pytest.fixture
def ready(client: TestClient, fake_angel: FakeAngel) -> TestClient:
    upload(client)
    fake_angel.quotes[NIFTY] = {"ltp": 25893.25, "close": 25780.40}
    fake_angel.quotes[VIX] = {"ltp": 15.8, "close": 15.42}
    fake_angel.quotes["901"] = {"ltp": 25979.65, "close": 25870, "opnInterest": 9000}
    return client


def quote_calls(fake: FakeAngel) -> list[dict[str, Any]]:
    return [json.loads(r.content) for r in fake.calls if r.url.path == angel.QUOTE]


def test_live_needs_login(client: TestClient) -> None:
    assert client.get(LIVE).status_code == 401


def test_live_before_contracts_are_loaded(client: TestClient) -> None:
    client.post("/api/auth/login", json=OWNER)
    res = client.get(LIVE)
    assert res.status_code == 503 and res.json()["error"]["code"] == "fno_not_ready"


def test_live_snapshot_in_one_quote_call(ready: TestClient, fake_angel: FakeAngel) -> None:
    ready.post("/api/auth/login", json=OWNER)
    res = ready.get(LIVE, params={"around": "25893.25"})
    assert res.status_code == 200
    body = res.json()
    (call,) = quote_calls(fake_angel)
    assert call["mode"] == "FULL"
    assert call["exchangeTokens"]["NSE"] == [NIFTY, VIX]
    assert len(call["exchangeTokens"]["NFO"]) == 1 + 42  # near future + 21 strikes x CE / PE
    assert body["spot"] == {
        "ltp": "25893.25",
        "prev": "25780.4",
        "change": "112.85",
        "change_pct": "0.44",
    }
    assert body["future"]["basis"] == "86.40" and body["vix"]["ltp"] == "15.8"
    # what the browser needs to move the page with live ticks
    assert (body["index_token"], body["vix_token"], body["future"]["token"]) == (NIFTY, VIX, "901")
    assert body["rate"] == 0.065
    assert body["lot_size"] == 65 and body["strike_step"] == "50.00"
    assert [e["date"] for e in body["expiries"]] == [SOON.isoformat(), LATER.isoformat()]
    assert body["expiry"] == SOON.isoformat()
    strikes = [r["strike"] for r in body["rows"]]
    assert len(strikes) == 21 and strikes[0] == "25400.00" and strikes[-1] == "26400.00"
    assert body["atm"] == "25900.00" and body["depth"] is None
    assert set(body["timing"]) == {"db_ms", "angel_ms", "calc_ms"}
    assert body["rows"][0]["ce"]["oi"] == 0


def test_live_window_follows_the_price_and_expiry(ready: TestClient) -> None:
    ready.post("/api/auth/login", json=OWNER)
    body = ready.get(LIVE, params={"around": "25120", "expiry": LATER.isoformat()}).json()
    strikes = [r["strike"] for r in body["rows"]]
    assert strikes[0] == "25000.00" and strikes[-1] == "25600.00"  # clipped at the lowest strike
    assert body["expiry"] == LATER.isoformat()
    assert body["rows"][0]["ce"]["token"] == "2000"  # noqa: S105
    bad = ready.get(LIVE, params={"expiry": (SOON + timedelta(days=1)).isoformat()})
    assert bad.status_code == 400 and bad.json()["error"]["code"] == "unknown_expiry"


def test_live_depth_for_the_focused_option(ready: TestClient, fake_angel: FakeAngel) -> None:
    depth = {
        "buy": [{"price": 101.5, "quantity": 650, "orders": 3}],
        "sell": [{"price": 102, "quantity": 130, "orders": 1}],
    }
    fake_angel.quotes["1036"] = {"ltp": 101.8, "close": 90, "opnInterest": 5000, "depth": depth}
    ready.post("/api/auth/login", json=OWNER)
    body = ready.get(LIVE, params={"around": "25900", "depth": "1036"}).json()
    assert body["depth"]["token"] == "1036"  # noqa: S105
    assert body["depth"]["buy"] == [{"price": "101.5", "qty": 650, "orders": 3}]
    row = next(r for r in body["rows"] if r["strike"] == "25900.00")
    assert row["ce"]["bid"] == "101.5" and row["ce"]["ask"] == "102"
    assert row["ce"]["iv"] is not None


def test_friend_uses_own_session_and_gets_no_owner_oi(
    ready: TestClient, fake_angel: FakeAngel
) -> None:
    ready.post("/api/auth/login", json=FRIEND)
    assert ready.get(LIVE).status_code == 200  # the fake Angel checks the friend's own key
    res = ready.get("/api/fno/oi-prev", params={"expiry": SOON.isoformat()}).json()
    assert res == {"available": False, "oi": {}}


def test_owner_previous_oi(ready: TestClient, session_factory: sessionmaker[Session]) -> None:
    today = datetime.now(IST).replace(hour=9, minute=15, second=0, microsecond=0)
    before, now = int((today - timedelta(hours=18)).timestamp()), int(today.timestamp())
    with session_factory() as s:
        s.add(
            FnoSeries(
                token="1036",  # noqa: S106
                interval="5m",
                exchange="NFO",
                data=series.encode([]),
                oi=points.encode([(before - 300, 4000), (before, 4200), (now, 5000)]),
                count=0,
                filled_to=today.date(),
            )
        )
        s.commit()
    ready.post("/api/auth/login", json=OWNER)
    reads: list[str] = []

    def spy(_c: Any, _cur: Any, sql: str, *_a: Any) -> None:
        if "fno_series.data" in sql:
            reads.append(sql)

    event.listen(session_factory.kw["bind"], "before_cursor_execute", spy)
    res = ready.get("/api/fno/oi-prev", params={"expiry": SOON.isoformat()}).json()
    event.remove(session_factory.kw["bind"], "before_cursor_execute", spy)
    assert res == {"available": True, "oi": {"1036": 4200}}
    assert reads == []  # the open interest only, never the candles


@pytest.fixture(autouse=True)
def _fresh_chart_cache() -> None:
    charts.clear_cache()


def candle_calls(fake: FakeAngel) -> list[dict[str, Any]]:
    return [json.loads(r.content) for r in fake.calls if r.url.path == angel.CANDLES]


def test_chart_index_and_option(ready: TestClient, fake_angel: FakeAngel) -> None:
    today = date.today()
    fake_angel.by_series[(NIFTY, "FIVE_MINUTE")] = five_min_rows(today, 25900)
    fake_angel.by_series[("1036", "FIVE_MINUTE")] = five_min_rows(today, 95)
    ts = [r[0] for r in five_min_rows(today, 1)]
    fake_angel.oi[("1036", "FIVE_MINUTE")] = [(str(t), 4000 + i) for i, t in enumerate(ts)]
    ready.post("/api/auth/login", json=OWNER)

    idx = ready.get("/api/fno/chart", params={"contract": NIFTY}).json()
    assert idx["kind"] == "INDEX" and len(idx["candles"]) == 3 and idx["oi"] == []
    assert idx["candles"][0]["c"] == "25900"

    opt = ready.get("/api/fno/chart", params={"contract": "1036"}).json()
    assert opt["kind"] == "CE" and len(opt["candles"]) == 3
    assert [p["v"] for p in opt["oi"]] == [4000, 4001, 4002]
    g = opt["greeks"][0]
    assert g["iv"] is not None and 0.4 < g["delta"] < 0.6 and g["theta"] < 0

    # the option chart reused the index candles the index chart fetched a moment ago
    assert [c["symboltoken"] for c in candle_calls(fake_angel)] == [NIFTY, "1036"]

    assert ready.get("/api/fno/chart", params={"contract": "77"}).status_code == 404
    assert ready.get("/api/fno/chart", params={"contract": "1; drop"}).status_code == 422


def test_live_reads_contracts_once(ready: TestClient, fake_angel: FakeAngel) -> None:
    from backend.fno.data import store

    ready.post("/api/auth/login", json=OWNER)
    ready.get(LIVE)
    keys = set(store._CACHE)
    ready.get(LIVE)
    assert set(store._CACHE) == keys and len(keys) == 2  # expiries + one chain, reused


def test_live_asks_angel_once_when_rate_limited(ready: TestClient, fake_angel: FakeAngel) -> None:
    ready.post("/api/auth/login", json=OWNER)
    fake_angel.busy = True
    res = ready.get(LIVE)
    assert res.status_code == 429 and res.json()["error"]["code"] == "angel_busy"
    assert len(quote_calls(fake_angel)) == 1  # no retries that would add to the limit


def _rows(day: date, closes: list[float], vol: int = 0) -> list[list[object]]:
    out: list[list[object]] = []
    for i, c in enumerate(closes):
        hh, mm = divmod(9 * 60 + 15 + 5 * i, 60)
        out.append([f"{day.isoformat()}T{hh:02d}:{mm:02d}:00+05:30", c, c + 5, c - 5, c, vol])
    return out


def test_levels_from_closed_candles(
    ready: TestClient, fake_angel: FakeAngel, monkeypatch: pytest.MonkeyPatch
) -> None:
    from backend.api.routes import fno_live

    fri, mon = date(2026, 1, 2), date(2026, 1, 5)
    monkeypatch.setattr(fno_live, "_now", lambda: datetime(2026, 1, 5, 9, 38, tzinfo=IST))
    # the 09:35 candle (27000) is still forming at 09:38 and must not count
    index = _rows(fri, [25900, 26000, 26050]) + _rows(mon, [26060, 26070, 26080, 26090, 27000])
    fake_angel.by_series[(NIFTY, "FIVE_MINUTE")] = index
    fake_angel.by_series[("901", "FIVE_MINUTE")] = _rows(mon, [1, 1, 1, 1, 1], vol=10)
    ready.post("/api/auth/login", json=OWNER)

    res = ready.get("/api/fno/levels", params={"vix": "6"})
    assert res.status_code == 200
    body = res.json()
    got = {x["kind"]: x["price"] for x in body["levels"]}
    assert body["session"] == "2026-01-05"
    assert (got["PDH"], got["PDL"], got["PDC"]) == ("26055.00", "25895.00", "26050.00")
    assert (got["ORH"], got["ORL"]) == ("26085.00", "26055.00")
    assert got["VWAP"] == "26075.00"  # 09:15-09:30 only, equal volume
    assert body["cpr"]["narrow"] in (True, False)
    assert body["day"]["kind"] == "RANGE"  # one close after the opening range so far

    # the index chart reuses the candles the levels just fetched
    ready.get("/api/fno/chart", params={"contract": NIFTY})
    assert [c["symboltoken"] for c in candle_calls(fake_angel)] == [NIFTY, "901"]
    assert ready.get("/api/fno/levels", params={"vix": "abc"}).status_code == 422


def test_levels_need_login(client: TestClient) -> None:
    assert client.get("/api/fno/levels").status_code == 401
