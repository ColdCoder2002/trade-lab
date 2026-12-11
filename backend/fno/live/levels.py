"""Today's price-action levels for the Nifty page, from the same cached 5m candles as the
chart (index) plus the near future's 5m volume (VWAP). Always the caller's own session."""

from datetime import datetime
from decimal import Decimal

from sqlalchemy.orm import Session

from backend.fno.config import Underlying
from backend.fno.data import store
from backend.fno.levels import levels
from backend.fno.levels.levels import SessionLevels
from backend.fno.live import chain, charts
from backend.integrations.angel import AngelClient
from backend.services import holidays
from backend.services.series import Bar

BAR_S = 300


def _closed(bars: list[Bar], now: datetime) -> list[Bar]:
    end = now.timestamp()
    return [b for b in bars if b.ts + BAR_S <= end]


def build(
    db: Session,
    client: AngelClient,
    u: Underlying,
    now: datetime,
    user: str = "",
    vix_change_pct: Decimal | None = None,
) -> SessionLevels:
    today = now.date()
    session = today if holidays.is_trading_day(today) else holidays.previous_trading_day(today)
    a = charts.first_day(today, 3)  # the chart's range, so both share one cached Angel call
    index = charts.cached_bars(client, user, "NSE", u.index_token, a, today)
    fut = chain.near_future(store.contracts(db, u.key, session), session)
    futures = charts.cached_bars(client, user, "NFO", fut.token, session, today) if fut else []
    return levels.compute(_closed(index, now), _closed(futures, now), session, vix_change_pct)
