"""Strategy scan: many strategies on one stock and timeframe, one compact row each."""

from collections import Counter
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal

from backend.analytics.backtest import metrics
from backend.analytics.backtest.run import ist_day
from backend.analytics.backtest.settings import Settings
from backend.analytics.backtest.types import ExitReason, Trade
from backend.analytics.strategy.schema import Strategy
from backend.analytics.tax import compute as tax
from backend.analytics.tax.trades import taxable
from backend.services.backtests import Prepared, Runs, buy_hold, simulate

TWO = Decimal("0.01")
ZERO = Decimal(0)


@dataclass(frozen=True)
class Hold:
    avg_days: Decimal
    min_days: int
    max_days: int
    avg_bars: Decimal
    min_bars: int
    max_bars: int


@dataclass(frozen=True)
class Row:
    strategy: Strategy
    settings: Settings
    summary: metrics.Summary
    tax: Decimal
    after_tax_return_pct: Decimal
    best_pct: Decimal  # best single trade, % of its cost
    worst_pct: Decimal
    hold: Hold
    exits: dict[ExitReason, int]
    open_trades: int
    train_return_pct: Decimal | None  # first 70% of the period
    test_return_pct: Decimal | None  # last 30%


@dataclass(frozen=True)
class BuyHoldRow:
    return_pct: Decimal
    cagr_pct: Decimal
    max_drawdown_pct: Decimal
    final_equity: Decimal


def plain(base: Settings) -> Settings:
    """Same as the /backtest form starts: pure entry / exit rules, no stop, target or trailing
    (a strategy's suggested risk is shown on the page, never applied on its own)."""
    return base.model_copy(
        update={"stop_loss": None, "target": None, "trailing": None, "breakeven": None}
    )


def _q(v: Decimal) -> Decimal:
    return v.quantize(TWO, ROUND_HALF_UP)


def hold_stats(trades: list[Trade]) -> Hold:
    if not trades:
        return Hold(ZERO, 0, 0, ZERO, 0, 0)
    days = [(t.exit_ts - t.entry_ts) // 86400 for t in trades]
    bars = [t.bars_held for t in trades]
    n = len(trades)
    return Hold(
        _q(Decimal(sum(days)) / n),
        min(days),
        max(days),
        _q(Decimal(sum(bars)) / n),
        min(bars),
        max(bars),
    )


def evaluate(p: Prepared, s: Strategy, settings: Settings, slab_pct: Decimal) -> tuple[Row, Runs]:
    """One strategy on one prepared stock: the compact row plus the full runs."""
    runs = simulate(p, s, settings, train_test=True)
    summary = runs.full.summary
    trades = runs.full.result.trades
    tax_total = tax.compute(taxable(trades, p.product), slab_pct).total
    pcts = [t.pnl_pct for t in trades]
    row = Row(
        strategy=s,
        settings=settings,
        summary=summary,
        tax=tax_total,
        after_tax_return_pct=metrics.pct(summary.net_pnl - tax_total, summary.capital),
        best_pct=_q(max(pcts, default=ZERO)),
        worst_pct=_q(min(pcts, default=ZERO)),
        hold=hold_stats(trades),
        exits=dict(Counter(t.exit_reason for t in trades)),
        open_trades=sum(t.is_open for t in trades),
        train_return_pct=runs.train.summary.return_pct if runs.train else None,
        test_return_pct=runs.test.summary.return_pct if runs.test else None,
    )
    return row, runs


def run(p: Prepared, strategies: list[Strategy], base: Settings, slab_pct: Decimal) -> list[Row]:
    settings = plain(base)
    return [evaluate(p, s, settings, slab_pct)[0] for s in strategies]


def buy_hold_row(p: Prepared, base: Settings) -> BuyHoldRow | None:
    bh = buy_hold(p, base)
    if bh is None:
        return None
    inside = p.candles[p.start : p.end]
    return BuyHoldRow(
        return_pct=bh.return_pct,
        cagr_pct=metrics.cagr(
            base.capital, bh.final_equity, ist_day(inside[0].ts), ist_day(inside[-1].ts)
        ),
        max_drawdown_pct=metrics.max_drawdown([c.close for c in inside])[1],
        final_equity=bh.final_equity,
    )
