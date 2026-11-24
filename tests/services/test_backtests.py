"""Benchmark helpers of the backtest service."""

from datetime import date, datetime
from zoneinfo import ZoneInfo

from sqlalchemy.orm import Session, sessionmaker

from backend.services import backtests, candles, series
from backend.services.indices import BY_SYMBOL

IST = ZoneInfo("Asia/Kolkata")


def bar(d: date, price: int) -> series.Bar:
    ts = int(datetime(d.year, d.month, d.day, 9, 15, tzinfo=IST).timestamp())
    return series.Bar(ts, price, price, price, price, 1)


def test_nifty_change_only_when_its_history_covers_the_window(
    session_factory: sessionmaker[Session],
) -> None:
    token = BY_SYMBOL["NIFTY50"].token
    with session_factory() as db:
        candles.save(
            db, token, "1d", [bar(date(2021, 11, 12), 10000), bar(date(2026, 11, 23), 15000)]
        )
        db.flush()
        assert backtests.index_change_pct(db, date(2021, 11, 8), date(2026, 11, 23)) == 50
        # a 15-year window but only 5 years of index data: no misleading number
        assert backtests.index_change_pct(db, date(2011, 11, 7), date(2026, 11, 23)) is None
