from datetime import date
from typing import Any

import pytest

from scripts import sync_fno
from tests.fno.helpers import master_row


def test_pick_keeps_only_configured_index_contracts() -> None:
    nifty = master_row("1", "CE", date(2026, 12, 8), 26000)
    rows = [
        nifty,
        {**nifty, "token": "2", "name": "BANKNIFTY"},
        {**nifty, "token": "3", "instrumenttype": "OPTSTK"},
        {"token": "4", "symbol": "RELIANCE-EQ", "exch_seg": "NSE", "name": "RELIANCE"},
    ]
    got = sync_fno.pick(rows)
    assert [r["token"] for r in got] == ["1"]
    assert set(got[0]) == set(sync_fno.FIELDS)


def test_stops_when_batches_make_no_progress(monkeypatch: pytest.MonkeyPatch) -> None:
    sent: list[str] = []
    stuck = {
        "status": "partial",
        "reason": "time_budget",
        "done": False,
        "synced": 0,
        "current": 8,
        "failed": ["1/5m AB1004"],
    }

    def fake_post(api: str, path: str, body: dict[str, Any], timeout: int = 90) -> dict[str, Any]:
        sent.append(path)
        return {"saved": 1, "dropped": 0} if path.endswith("contracts") else stuck

    monkeypatch.setattr(sync_fno, "post", fake_post)
    monkeypatch.setattr(
        sync_fno, "load_master", lambda _: [master_row("1", "FUT", date(2026, 12, 29))]
    )
    monkeypatch.setattr("sys.argv", ["sync_fno.py"])
    with pytest.raises(SystemExit, match="no progress in 3 batches"):
        sync_fno.main()
    assert sent.count("/api/cron/fno/sync") == sync_fno.STUCK_BATCHES
