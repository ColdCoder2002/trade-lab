"""Run one backtest on stored candles: data, signals, engine, report numbers."""

from collections import defaultdict
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal
from typing import Literal

from sqlalchemy.orm import Session

from backend.analytics.backtest import corporate, explain, metrics
from backend.analytics.backtest import run as engine
from backend.analytics.backtest.settings import Settings
from backend.analytics.backtest.types import Candle, Intrabar, RunResult
from backend.analytics.strategy import signals
from backend.analytics.strategy.registry import Data
from backend.analytics.strategy.schema import INTRADAY, Strategy, Timeframe
from backend.analytics.tax import compute as tax
from backend.analytics.tax.trades import taxable
from backend.integrations.angel import AngelClient
from backend.reference.charges import Product
from backend.reference.corporate_actions import ADJUSTMENTS
from backend.services import candles, series
from backend.services.indices import BY_SYMBOL as INDEX_DEFS

Period = Literal["1Y", "3Y", "5Y", "10Y", "15Y", "max", "custom"]
YEARS = {"1Y": 1, "3Y": 3, "5Y": 5, "10Y": 10, "15Y": 15}
BASE: dict[str, str] = {"1D": "1d", "1W": "1d", "1h": "1h", "15m": "15m"}
TRAIN_SHARE = Decimal("0.7")
MIN_BARS = 30
INDEX_SLACK_DAYS = 10  # holidays at the start of a window


class NotEnoughDataError(Exception):
    pass


@dataclass(frozen=True)
class Job:
    strategy: Strategy
    timeframe: Timeframe
    settings: Settings
    period: Period = "5Y"
    start: date | None = None
    end: date | None = None
    train_test: bool = False
    slab_pct: Decimal = Decimal(30)


@dataclass(frozen=True)
class Part:
    result: RunResult
    summary: metrics.Summary


@dataclass(frozen=True)
class Outcome:
    candles: list[Candle]  # the trading window
    product: Product
    full: Part
    drawdown: list[Decimal]
    buy_hold: metrics.BuyHold | None
    nifty_pct: Decimal | None
    splits: list[corporate.SplitFlag]
    train: Part | None
    test: Part | None
    split_ts: int | None
    reasons: list[explain.Reasons]
    tax: tax.TaxReport


def to_candles(bars: list[series.Bar]) -> list[Candle]:
    def rs(p: int) -> Decimal:
        return Decimal(p).scaleb(-2)

    return [Candle(b.ts, rs(b.o), rs(b.h), rs(b.low), rs(b.c), b.v) for b in bars]


def to_data(cs: list[Candle]) -> Data:
    return Data(
        ts=[c.ts for c in cs],
        open=[float(c.open) for c in cs],
        high=[float(c.high) for c in cs],
        low=[float(c.low) for c in cs],
        close=[float(c.close) for c in cs],
        volume=[c.volume for c in cs],
    )


def load_bars(
    db: Session, token: str, tf: Timeframe, client: Callable[[], AngelClient], today: date
) -> list[series.Bar]:
    bars, _ = candles.stored_or_fill(db, client, token, BASE[tf], today)
    return series.weekly(bars) if tf == "1W" else bars


def _hour_key(ts: int) -> object:
    since_open = (ts - series.day_start_ts(ts)) // 60 - series.SESSION_START_MIN
    return series.day_start_ts(ts) + (series.SESSION_START_MIN + (since_open // 60) * 60) * 60


def _day_key(ts: int) -> object:
    return series.ist(ts).date()


def _week_key(ts: int) -> object:
    return series.ist(ts).isocalendar()[:2]


# finer stored candles that sit inside one candle; later sources win (15m is finer than 1h
# but only 6 months deep, 1h covers 2 years)
FINER: dict[str, tuple[tuple[str, ...], Callable[[int], object]]] = {
    "1W": (("1d",), _week_key),
    "1D": (("1h", "15m"), _day_key),
    "1h": (("15m",), _hour_key),
}


def intrabar_lookup(db: Session, token: str, tf: Timeframe) -> Intrabar | None:
    if tf not in FINER:
        return None
    sources, bucket = FINER[tf]
    groups: dict[object, list[Candle]] = {}
    for interval in sources:
        fresh: dict[object, list[Candle]] = defaultdict(list)
        for c in to_candles(candles.load(db, token, interval) or []):
            fresh[bucket(c.ts)].append(c)
        groups.update(fresh)
    if not groups:
        return None
    return lambda c: groups.get(bucket(c.ts))


def window(
    cs: list[Candle], period: Period, lo: date | None, hi: date | None, today: date
) -> tuple[int, int]:
    days = [engine.ist_day(c.ts) for c in cs]
    if period == "custom":
        lo = lo or days[0]
        hi = hi or today
    elif period == "max":
        lo, hi = days[0], today
    else:
        lo, hi = today - timedelta(days=round(365.25 * YEARS[period])), today
    start = next((i for i, d in enumerate(days) if d >= lo), len(cs))
    end = next((i for i, d in enumerate(days) if d > hi), len(cs))
    return start, end


def index_change_pct(
    db: Session, first: date, last: date, symbol: str = "NIFTY50"
) -> Decimal | None:
    bars = candles.load(db, INDEX_DEFS[symbol].token, "1d") or []
    inside = [b for b in bars if first <= series.ist(b.ts).date() <= last]
    if len(inside) < 2 or inside[0].o <= 0:
        return None
    if (series.ist(inside[0].ts).date() - first).days > INDEX_SLACK_DAYS:
        return None  # index history starts later than the stock's window: not comparable
    return metrics.pct(Decimal(inside[-1].c - inside[0].o), Decimal(inside[0].o))


@dataclass(frozen=True)
class Prepared:
    """Candles and signals for one stock and timeframe, shared by every strategy run on it."""

    token: str
    timeframe: Timeframe
    candles: list[Candle]  # whole stored series (warm-up included)
    start: int
    end: int
    evaluator: signals.Evaluator
    product: Product


def prepare(
    db: Session,
    token: str,
    timeframe: Timeframe,
    period: Period,
    lo: date | None,
    hi: date | None,
    client: Callable[[], AngelClient],
    today: date,
) -> Prepared:
    return from_bars(
        token, timeframe, load_bars(db, token, timeframe, client, today), period, lo, hi, today
    )


def from_bars(
    token: str,
    timeframe: Timeframe,
    bars: list[series.Bar],
    period: Period,
    lo: date | None,
    hi: date | None,
    today: date,
) -> Prepared:
    """Same as `prepare`, for bars already loaded (multi-stock runs use stored data only)."""
    cs = corporate.adjust(to_candles(bars), ADJUSTMENTS.get(token, ()))
    if len(cs) < MIN_BARS:
        raise NotEnoughDataError("Not enough candles for this stock and timeframe yet.")
    start, end = window(cs, period, lo, hi, today)
    if end - start < 2:
        raise NotEnoughDataError("No candles in the chosen period.")
    product: Product = "MIS" if timeframe in INTRADAY else "CNC"
    return Prepared(token, timeframe, cs, start, end, signals.Evaluator(to_data(cs)), product)


@dataclass(frozen=True)
class Runs:
    entries: list[bool]
    exits: list[bool]
    full: Part
    train: Part | None
    test: Part | None
    split_ts: int | None


def simulate(
    p: Prepared,
    strategy: Strategy,
    settings: Settings,
    train_test: bool,
    intrabar: Intrabar | None = None,
) -> Runs:
    entries = [v is True for v in p.evaluator.rule(strategy.entry)]
    exits = [v is True for v in p.evaluator.rule(strategy.exit)]

    def part(a: int, b: int) -> Part:
        res = engine.run(
            p.candles,
            entries,
            exits,
            settings,
            strategy.side,
            p.product,
            start=a,
            end=b,
            intrabar=intrabar,
        )
        return Part(res, metrics.summarize(res))

    full = part(p.start, p.end)
    train = test = None
    split_ts = None
    if train_test and p.end - p.start >= 2 * MIN_BARS:
        split = p.start + int((p.end - p.start) * TRAIN_SHARE)
        train, test, split_ts = part(p.start, split), part(split, p.end), p.candles[split].ts
    return Runs(entries, exits, full, train, test, split_ts)


def buy_hold(p: Prepared, settings: Settings) -> metrics.BuyHold | None:
    inside = p.candles[p.start : p.end]
    if p.product != "CNC":
        return None
    return metrics.buy_and_hold(inside, settings.capital, settings.profile, p.product)


def nifty_pct(db: Session, p: Prepared) -> Decimal | None:
    inside = p.candles[p.start : p.end]
    return index_change_pct(db, engine.ist_day(inside[0].ts), engine.ist_day(inside[-1].ts))


def run_job(
    db: Session, token: str, job: Job, client: Callable[[], AngelClient], today: date
) -> Outcome:
    p = prepare(db, token, job.timeframe, job.period, job.start, job.end, client, today)
    precise = job.settings.accuracy == "precise"
    intrabar = intrabar_lookup(db, token, job.timeframe) if precise else None
    runs = simulate(p, job.strategy, job.settings, job.train_test, intrabar)
    full = runs.full
    inside = p.candles[p.start : p.end]
    index = {c.ts: k for k, c in enumerate(p.candles)}
    return Outcome(
        candles=inside,
        product=p.product,
        full=full,
        drawdown=metrics.drawdown_series([pt.equity for pt in full.result.equity]),
        buy_hold=buy_hold(p, job.settings),
        nifty_pct=nifty_pct(db, p),
        splits=corporate.detect_splits(inside),
        train=runs.train,
        test=runs.test,
        split_ts=runs.split_ts,
        reasons=[
            explain.explain(t, job.strategy, p.evaluator, p.candles, index)
            for t in full.result.trades
        ],
        tax=tax.compute(taxable(full.result.trades, p.product), job.slab_pct),
    )
