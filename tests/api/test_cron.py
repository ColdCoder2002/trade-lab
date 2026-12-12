from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event
from sqlalchemy.orm import Session, sessionmaker

from backend.services import candles, index_history, instruments
from tests.conftest import FakeAngel

SECRET = "s" * 40
OWNER = {"client_code": "OWNER1", "mpin": "1111", "totp": "123456"}
FRIEND = {"client_code": "FRIEND2", "mpin": "2222", "totp": "654321", "api_key": "friendKey22"}
BATCH = "/api/cron/sync-batch"
MASTER = "/api/cron/instruments"


@pytest.fixture(autouse=True)
def _secret(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CRON_SECRET", SECRET)


def auth(secret: str = SECRET) -> dict[str, str]:
    return {"Authorization": f"Bearer {secret}"}


def daily_rows(n: int) -> list[list[object]]:
    d = date.today() - timedelta(days=1)
    out: list[list[object]] = []
    while len(out) < n:
        if d.weekday() < 5:
            out.append([f"{d.isoformat()}T00:00:00+05:30", 10, 11, 9, 10, 100])
        d -= timedelta(days=1)
    return sorted(out, key=lambda r: str(r[0]))


@pytest.mark.parametrize("url", [BATCH, MASTER, "/api/cron/delivery"])
def test_rejects_missing_or_wrong_secret(client: TestClient, url: str) -> None:
    assert client.post(url, json={}).status_code == 401
    assert client.post(url, json={}, headers=auth("x" * 40)).status_code == 401


def test_not_configured(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CRON_SECRET", "too-short")
    assert client.post(BATCH, json={}, headers=auth()).status_code == 503


def test_skips_without_owner_session(client: TestClient, fake_angel: FakeAngel) -> None:
    res = client.post(BATCH, json={}, headers=auth())
    assert res.json()["status"] == "skipped" and res.json()["reason"] == "no_owner_session"
    assert fake_angel.calls == []


def test_never_uses_friend_session(client: TestClient, fake_angel: FakeAngel) -> None:
    client.post("/api/auth/login", json=FRIEND)
    calls = len(fake_angel.calls)
    assert client.post(BATCH, json={}, headers=auth()).json()["reason"] == "no_owner_session"
    assert len(fake_angel.calls) == calls


def test_batch_syncs_preload_set_and_resumes(
    client: TestClient, fake_angel: FakeAngel, session_factory: sessionmaker[Session]
) -> None:
    fake_angel.candles = daily_rows(30)
    client.post("/api/auth/login", json=OWNER)
    # tiny budget: one instrument per call, then continue from the cursor
    seen = []
    cursor = None
    for _ in range(10):
        body = client.post(BATCH, json={"cursor": cursor, "budget_s": 1}, headers=auth()).json()
        assert body["status"] == "ok"
        seen.append(body["next_cursor"])
        cursor = body["next_cursor"]
        if body["done"]:
            break
    with session_factory() as s:
        preload = instruments.preload_tokens(s)
        assert set(candles.cached_tokens(s)) == set(preload)
    # all 3 seeded members + 2 indices
    assert len(preload) == 5


def test_rerun_skips_fresh_instruments(client: TestClient, fake_angel: FakeAngel) -> None:
    fake_angel.candles = daily_rows(30)
    client.post("/api/auth/login", json=OWNER)
    first = client.post(BATCH, json={}, headers=auth()).json()
    assert first["done"] and first["synced"] == 5
    calls = len(fake_angel.calls)
    second = client.post(BATCH, json={}, headers=auth()).json()
    # freshness needs the last session closed; either way nothing breaks
    assert second["done"]
    assert second["synced"] + second["fresh"] == 5
    if second["fresh"] == 5:
        assert len(fake_angel.calls) == calls


def test_session_expired_stops(client: TestClient, fake_angel: FakeAngel) -> None:
    client.post("/api/auth/login", json=OWNER)
    fake_angel.reject_candles = True  # AG8001
    res = client.post(BATCH, json={}, headers=auth()).json()
    assert res == {**res, "status": "skipped", "reason": "angel_session_expired"}


def test_angel_busy_returns_partial(client: TestClient, fake_angel: FakeAngel) -> None:
    client.post("/api/auth/login", json=OWNER)
    fake_angel.busy = True
    res = client.post(BATCH, json={}, headers=auth()).json()
    assert res["status"] == "partial" and res["reason"] == "angel_busy" and not res["done"]


def test_master_upload_replaces_members(
    client: TestClient, session_factory: sessionmaker[Session]
) -> None:
    payload = {
        "instruments": [
            {
                "token": "2885",
                "symbol": "RELIANCE",
                "name": "Reliance",
                "kind": "EQ",
                "industry": "Oil",
            },
            {"token": "1594", "symbol": "INFY", "name": "Infosys", "kind": "EQ", "industry": "IT"},
            {"token": "99926000", "symbol": "NIFTY50", "name": "Nifty 50", "kind": "INDEX"},
        ],
        "members": {"NIFTY50": ["INFY", "RELIANCE", "UNKNOWN"]},
    }
    res = client.post(MASTER, json=payload, headers=auth())
    assert res.status_code == 200
    assert res.json()["members"] == {"NIFTY50": 2}
    with session_factory() as s:
        assert [i.symbol for i in instruments.members(s, "NIFTY50")] == ["INFY", "RELIANCE"]
        assert instruments.by_symbol(s, "infy") is not None
        # the monthly upload also keeps a dated copy of each list
        snap = index_history.members_at(s, "NIFTY50", date.today() + timedelta(days=1))
        assert snap is not None and snap[1] == ["INFY", "RELIANCE", "UNKNOWN"]


def test_master_validates_input(client: TestClient) -> None:
    bad = {"instruments": [{"token": "x1", "symbol": "A", "kind": "EQ"}]}
    assert client.post(MASTER, json=bad, headers=auth()).status_code == 422


def test_storage_guard(client: TestClient) -> None:
    assert client.post("/api/cron/storage-guard").status_code == 401
    res = client.post("/api/cron/storage-guard", headers=auth())
    assert res.status_code == 200
    body = res.json()
    assert body["ok"] is True and body["evicted"] == 0 and body["view_only"] is False


def test_update_checks(client: TestClient) -> None:
    url = "/api/cron/update-checks"
    assert client.post(url).status_code == 401
    res = client.post(url, headers=auth())
    assert res.status_code == 200
    body = res.json()
    assert body["title"].startswith("Update checklist:") and "## Automatic checks" in body["body"]
    assert body["problems"] >= 1  # no candles synced in the test database


def test_delivery_figures_are_merged_per_stock(client: TestClient) -> None:
    body = {"series": {"RELIANCE": [["2026-11-27", 1000, 4512]], "NOSUCH": [["2026-11-27", 1, 1]]}}
    res = client.post("/api/cron/delivery", json=body, headers=auth())
    assert res.json() == {"stocks": 1, "unknown": 1}
    bad = {"series": {"RELIANCE": [["2026-11-27", 1000, 20000]]}}  # over 100%
    assert client.post("/api/cron/delivery", json=bad, headers=auth()).status_code == 422


def test_usage_report(client: TestClient) -> None:
    url = "/api/cron/usage-report"
    assert client.post(url, json={}).status_code == 401
    res = client.post(url, json={"github_minutes": 1600, "backup_age_days": 2}, headers=auth())
    assert res.status_code == 200
    body = res.json()
    assert body["max_pct"] == 80 and body["sent"] is False  # no Telegram link in tests
    assert "GitHub Actions</b>: 1,600 / 2,000 min · 80%" in body["text"]
    assert "Cloudflare today</b>: not measured" in body["text"]


def test_usage_report_without_backup_is_worst(client: TestClient) -> None:
    res = client.post("/api/cron/usage-report", json={}, headers=auth())
    assert res.json()["max_pct"] == 100
    assert "Last backup</b>: not measured · none found" in res.json()["text"]


def test_batch_reads_candles_once_per_chunk(
    client: TestClient, fake_angel: FakeAngel, session_factory: sessionmaker[Session]
) -> None:
    # the jobs run far from the database: each stock must not cost a query per series
    fake_angel.candles = daily_rows(30)
    client.post("/api/auth/login", json=OWNER)
    client.post(BATCH, json={"force": True}, headers=auth())
    reads: list[str] = []

    def seen(_c: object, _cur: object, stmt: str, *_a: object) -> None:
        if stmt.lstrip().upper().startswith("SELECT") and "FROM candle_series" in stmt:
            reads.append(stmt)

    event.listen(session_factory.kw["bind"], "before_cursor_execute", seen)
    body = client.post(BATCH, json={"force": True}, headers=auth()).json()
    assert body["synced"] == 5
    assert len([r for r in reads if "candle_series.data" in r]) == 1  # one prefetch, 5 stocks


def test_usage_report_public_repo_minutes_are_free(client: TestClient) -> None:
    body = {"github_minutes": 1900, "github_public": True, "backup_age_days": 1}
    res = client.post("/api/cron/usage-report", json=body, headers=auth()).json()
    assert "GitHub Actions</b>: not measured · free while the repo is public (1900" in res["text"]
    assert res["max_pct"] < 70


def test_usage_watch_sends_only_new_steps(client: TestClient) -> None:
    url = "/api/cron/usage-report"
    watch = {"github_minutes": 700, "backup_age_days": 1, "mode": "watch"}
    first = client.post(url, json=watch, headers=auth()).json()
    assert first["alerts"] == 1
    assert "GitHub Actions</b> crossed 30%" in first["text"] and "📊" not in first["text"]
    again = client.post(url, json=watch, headers=auth()).json()
    assert again == {"text": "", "sent": False, "max_pct": 35, "alerts": 0}
    report = client.post(url, json={**watch, "mode": "report"}, headers=auth()).json()
    assert report["alerts"] == 0 and "📊" in report["text"]
    assert "Supabase egress</b>: not measured · no API" in report["text"]
