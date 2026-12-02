from datetime import date, datetime
from decimal import Decimal

from backend.fno.data import contracts as cx
from backend.fno.live import chain
from backend.fno.live.chain import Row, Side
from backend.fno.pricing import bs
from tests.fno.helpers import chain as master_chain
from tests.fno.helpers import master_row

NOW = datetime(2026, 12, 2, 13, 20, tzinfo=bs.IST)
D = Decimal


def side(oi: int, ltp: str = "100", iv: float | None = 12.0) -> Side:
    return Side("1", "X", D(ltp), D(ltp), D(0), oi, 0, None, None, iv, None, None, None, None)


def test_parse_quote_with_depth() -> None:
    q = chain.parse_quote(
        {
            "symbolToken": "1001",
            "ltp": 112.4,
            "close": 98.1,
            "opnInterest": 1234500,
            "tradeVolume": 99,
            "depth": {
                "buy": [
                    {"price": 112.3, "quantity": 650, "orders": 4},
                    {"price": 0, "quantity": 0},
                ],
                "sell": [{"price": 112.55, "quantity": 325, "orders": 2}],
            },
        }
    )
    assert q.ltp == D("112.4") and q.prev == D("98.1") and q.oi == 1234500
    assert q.bid == D("112.3") and q.ask == D("112.55")
    assert len(q.buy) == 1  # empty levels dropped
    empty = chain.parse_quote({"symbolToken": "2", "ltp": 5, "close": 4})
    assert empty.bid is None and empty.ask is None and empty.oi == 0


def test_expiries_weekly_and_monthly() -> None:
    rows = [
        *master_chain(date(2026, 12, 8), range(25900, 26000, 50), 1),
        *master_chain(date(2026, 12, 15), range(25900, 26000, 50), 10),
        *master_chain(date(2026, 12, 29), range(25900, 26000, 50), 20),
        *master_chain(date(2027, 1, 26), range(25900, 26000, 50), 30),
        master_row("900", "FUT", date(2026, 12, 29)),
    ]
    cs = cx.from_master(rows, {"NIFTY"})
    days = cx.expiries([c for c in cs if c.kind != "FUT"], None, date(2026, 12, 2))
    ex = chain.expiry_list(days, date(2026, 12, 2))
    assert [(e.day.day, e.days, e.monthly) for e in ex] == [
        (8, 6, False),
        (15, 13, False),
        (29, 27, True),
        (26, 55, True),
    ]
    fut = chain.near_future(cs, date(2026, 12, 2))
    assert fut is not None and fut.token == "900"  # noqa: S105


def test_rows_iv_from_bid_ask_middle() -> None:
    cs = cx.from_master(master_chain(date(2026, 12, 8), range(25900, 25950, 50), 1), {"NIFTY"})
    spot = D("25893.25")
    t = bs.years_to(date(2026, 12, 8), NOW)
    fair = bs.price(25893.25, 25900, t, 0.11, 0.065, True)
    quotes = {
        "1": chain.parse_quote(
            {
                "symbolToken": "1",
                "ltp": 999,  # stale last trade: ignored when bid and ask exist
                "close": 150,
                "depth": {
                    "buy": [{"price": round(fair - 0.5, 2), "quantity": 65}],
                    "sell": [{"price": round(fair + 0.5, 2), "quantity": 65}],
                },
            }
        )
    }
    (row,) = chain.rows(cs, quotes, spot, NOW, 0.065)
    assert row.strike == D("25900.00") and row.pe is None and row.ce is not None
    assert row.ce.iv is not None and abs(row.ce.iv - 11.0) < 0.05
    assert row.ce.delta is not None and 0.45 < row.ce.delta < 0.55
    assert row.ce.change_pct == D("566.00")


def test_max_pain_and_summary() -> None:
    rs = [
        Row(D(25800), side(100, "150"), side(900, "40")),
        Row(D(25900), side(400, "90", 11.0), side(500, "95", 13.0)),
        Row(D(26000), side(1000, "45"), side(100, "160")),
    ]
    # buyers' payout at 25900: calls 100*100 = 10,000, puts 100*100 = 10,000 (least)
    assert chain.max_pain(rs) == D(25900)
    s = chain.summarize(rs, D("25893.25"))
    assert s.atm == D(25900) and s.straddle == D(185)
    assert s.pcr == D("1.00")  # 1500 puts / 1500 calls
    assert s.support == D(25800) and s.resistance == D(26000)
    assert s.atm_iv == 12.0


def test_summary_without_oi() -> None:
    rs = [Row(D(25900), side(0), side(0))]
    s = chain.summarize(rs, D(25900))
    assert s.pcr is None and s.max_pain is None and s.support is None and s.resistance is None
    assert chain.summarize([], D(1)).atm is None
