from datetime import date, datetime
from decimal import Decimal

from sqlalchemy.orm import Session, sessionmaker

from backend.db.models import PaperFill, PaperOrder, User
from backend.services import candles, paper_analysis, series
from tests.conftest import seed_instruments
from tests.services.test_journal import IST, closes

D = Decimal
FIRST = date(2026, 9, 1)
TODAY = date(2026, 11, 27)
N = 70  # weekdays from 1 Sep, past 26 Nov


def fill(db: Session, token: str, symbol: str, qty: int, price: str, day: date = FIRST) -> None:
    o = PaperOrder(
        user_id=1,
        token=token,
        symbol=symbol,
        side="buy",
        product="CNC",
        kind="MARKET",
        role="ENTRY",
        qty=qty,
        ref_price=D(price),
        active_from=0,
        status="FILLED",
        reason="",
        amo=False,
        source="manual",
    )
    db.add(o)
    db.flush()
    db.add(
        PaperFill(
            user_id=1,
            order_id=o.id,
            token=token,
            symbol=symbol,
            side="buy",
            product="CNC",
            qty=qty,
            price=D(price),
            ts=0,
            day=day,
            charges=D(0),
        )
    )


def test_analysis_as_of_previous_day(session_factory: sessionmaker[Session]) -> None:
    seed_instruments(session_factory)
    with session_factory() as db:
        db.add(User(id=1, client_code="OWNER1"))
        db.commit()
        empty = paper_analysis.build(db, 1, TODAY)
        assert empty.as_of is None and [(a.name, a.pct) for a in empty.assets] == [
            ("Cash", "100.00")
        ]

        candles.save(db, "2885", "1d", closes(FIRST, [120] * N))  # RELIANCE: Nifty 50 = large cap
        candles.save(db, "3045", "1d", closes(FIRST, [150] * N))  # SBIN: small cap here
        candles.save(db, "99926000", "1d", closes(FIRST, [200] * 60 + [220] * (N - 60)))
        t0 = int(datetime(2026, 11, 26, 9, 15, tzinfo=IST).timestamp())
        candles.save(
            db,
            "2885",
            "15m",
            [
                series.Bar(t0, 12000, 12100, 12000, 12100, 1),
                series.Bar(t0 + 900, 12100, 12200, 12100, 12200, 1),
            ],
        )
        fill(db, "2885", "RELIANCE", 10, "100")
        fill(db, "3045", "SBIN", 5, "200")
        db.commit()

        a = paper_analysis.build(db, 1, TODAY)
    assert a.as_of == "2026-11-26" and a.days == 86
    assert (a.value, a.invested, a.pnl, a.pnl_pct) == ("1950.00", "2000.00", "-50.00", "-2.50")
    assert a.points[0].day == "2026-09-01" and a.points[-1].value == "1950.00"
    # Same Rs 2,000 in Nifty on 1 Sep (10 units at 200) is worth 2,200 at 220.
    assert a.portfolio.absolute == "-2.50" and a.nifty.absolute == "10.00"
    assert a.portfolio.xirr is not None and D(a.portfolio.xirr) < 0 < D(a.nifty.xirr or "0")
    assert [(g.name, g.stocks, g.value, g.pct) for g in a.market_cap] == [
        ("Large cap", 1, "1200.00", "61.54"),
        ("Small cap", 1, "750.00", "38.46"),
    ]
    assert [g.name for g in a.sectors] == ["Oil Gas", "Financial Services"]
    assert [(i.symbol, i.qty, i.value, i.invested) for i in a.market_cap[0].items] == [
        ("RELIANCE", 10, "1200.00", "1000.00")
    ]
    # 1D / 1W: 15-minute values on 26 Nov (SBIN has no 15m candles, so it stays at its close).
    assert [(t.value, t.invested) for t in a.intraday] == [
        ("1960.00", "2000.00"),
        ("1970.00", "2000.00"),
    ]
    assert [(g.name, g.value) for g in a.assets] == [("Stocks", "1950.00"), ("Cash", "998000.00")]
    assert [(h.symbol, h.short_loss, h.long_loss) for h in a.harvest] == [
        ("SBIN", "250.00", "0.00")
    ]
    assert a.fy == "2026-27" and a.saving == "0.00"
