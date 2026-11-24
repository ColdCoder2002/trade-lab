"""One strategy on many stored stocks: a row, the trades and a weekly equity line for each."""

from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy.orm import Session

from backend.analytics.backtest import corporate
from backend.analytics.backtest.metrics import buy_and_hold
from backend.analytics.backtest.settings import Settings
from backend.analytics.backtest.types import EquityPoint, Trade
from backend.analytics.strategy.schema import Strategy, Timeframe
from backend.db.models import Instrument
from backend.services import backtests, candles, series
from backend.services.backtests import BASE, YEARS, NotEnoughDataError, Period
from backend.services.indices import BY_SYMBOL as INDEX_DEFS
from backend.services.scan import Row, evaluate

MAX_BATCH = 25


@dataclass(frozen=True)
class StockResult:
    inst: Instrument
    row: Row
    trades: list[Trade]
    equity: list[tuple[int, float]]  # weekly, as a multiple of the starting capital
    buy_hold_pct: Decimal | None
    start_ts: int
    end_ts: int
    price_min: Decimal  # lowest close in the window (one share must fit in the capital)
    price_max: Decimal
    splits: list[corporate.SplitFlag]  # overnight jumps that look like an unadjusted split


@dataclass(frozen=True)
class Skipped:
    symbol: str
    reason: str


def _week(ts: int) -> tuple[int, int]:
    return series.ist(ts).isocalendar()[:2]


def weekly(points: list[EquityPoint], capital: Decimal) -> list[tuple[int, float]]:
    """Last equity of each ISO week divided by the capital (keeps responses small)."""
    out: dict[tuple[int, int], tuple[int, float]] = {}
    for p in points:
        out[_week(p.ts)] = (p.ts, round(float(p.equity / capital), 5))
    return list(out.values())


def run_stock(
    db: Session,
    inst: Instrument,
    strategy: Strategy,
    settings: Settings,
    timeframe: Timeframe,
    period: Period,
    lo: date | None,
    hi: date | None,
    slab_pct: Decimal,
    today: date,
) -> StockResult | Skipped:
    bars = candles.load(db, inst.token, BASE[timeframe])
    if not bars:
        return Skipped(inst.symbol, "not stored yet (open the stock once to download it)")
    if timeframe == "1W":
        bars = series.weekly(bars)
    try:
        p = backtests.from_bars(inst.token, timeframe, bars, period, lo, hi, today)
    except NotEnoughDataError as exc:
        return Skipped(inst.symbol, str(exc))
    row, runs = evaluate(p, strategy, settings, slab_pct)
    inside = p.candles[p.start : p.end]
    bh = buy_and_hold(inside, settings.capital, settings.profile, p.product)
    return StockResult(
        inst=inst,
        row=row,
        trades=runs.full.result.trades,
        equity=weekly(runs.full.result.equity, settings.capital),
        buy_hold_pct=None if bh is None else bh.return_pct,
        start_ts=inside[0].ts,
        end_ts=inside[-1].ts,
        price_min=min(c.close for c in inside),
        price_max=max(c.close for c in inside),
        splits=corporate.detect_splits(inside),
    )


def nifty_weekly(
    db: Session, period: Period, lo: date | None, hi: date | None, today: date
) -> list[tuple[int, float]]:
    """Nifty 50 over the chosen period, weekly, as a multiple of its first open."""
    bars = candles.load(db, INDEX_DEFS["NIFTY50"].token, "1d") or []
    if period == "custom":
        first, last = lo or date.min, hi or today
    elif period == "max":
        first, last = date.min, today
    else:
        first, last = today - timedelta(days=round(365.25 * YEARS[period])), today
    inside = [b for b in bars if first <= series.ist(b.ts).date() <= last]
    if not inside or inside[0].o <= 0:
        return []
    base = inside[0].o
    out: dict[tuple[int, int], tuple[int, float]] = {}
    for b in inside:
        out[_week(b.ts)] = (b.ts, round(b.c / base, 5))
    return list(out.values())
