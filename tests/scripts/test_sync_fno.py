from datetime import date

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
