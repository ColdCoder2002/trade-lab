"""Report numbers from a run. Money stays Decimal; ratios (Sharpe etc.) are floats."""

from dataclasses import dataclass
from datetime import date
from decimal import ROUND_FLOOR, ROUND_HALF_UP, Decimal
from itertools import pairwise
from math import sqrt
from statistics import fmean, pstdev

from backend.analytics.backtest.charges import Charges, order_charges, paise
from backend.analytics.backtest.run import ist_day
from backend.analytics.backtest.types import Candle, EquityPoint, RunResult, Trade
from backend.reference.brokers import BrokerProfile
from backend.reference.charges import Product

TWO = Decimal("0.01")
ZERO = Decimal(0)
TRADING_DAYS = 252


def pct(part: Decimal, whole: Decimal) -> Decimal:
    return (part / whole * 100).quantize(TWO, ROUND_HALF_UP) if whole else ZERO


def max_drawdown(equity: list[Decimal]) -> tuple[Decimal, Decimal]:
    """(worst drop in Rs, worst drop in % of the running peak)."""
    peak, worst_abs, worst_pct = ZERO, ZERO, ZERO
    for v in equity:
        peak = max(peak, v)
        if peak > 0:
            worst_abs = max(worst_abs, peak - v)
            worst_pct = max(worst_pct, (peak - v) / peak * 100)
    return paise(worst_abs), worst_pct.quantize(TWO, ROUND_HALF_UP)


def drawdown_series(equity: list[Decimal]) -> list[Decimal]:
    peak, out = ZERO, []
    for v in equity:
        peak = max(peak, v)
        out.append(((v - peak) / peak * 100).quantize(TWO, ROUND_HALF_UP) if peak else ZERO)
    return out


def cagr(start: Decimal, end: Decimal, first: date, last: date) -> Decimal:
    years = (last - first).days / 365.25
    if years <= 0 or start <= 0 or end <= 0:
        return ZERO
    return Decimal(repr(((float(end) / float(start)) ** (1 / years) - 1) * 100)).quantize(TWO)


def daily_closes(points: list[EquityPoint]) -> list[Decimal]:
    """Equity at the end of each IST day (intraday runs have many points per day)."""
    out: dict[date, Decimal] = {}
    for p in points:
        out[ist_day(p.ts)] = p.equity
    return list(out.values())


def sharpe_sortino(daily: list[Decimal]) -> tuple[float, float]:
    rets = [float(b / a - 1) for a, b in pairwise(daily) if a > 0]
    if len(rets) < 2:
        return 0.0, 0.0
    mean, sd = fmean(rets), pstdev(rets)
    downside = sqrt(fmean([min(r, 0.0) ** 2 for r in rets]))
    k = sqrt(TRADING_DAYS)
    return (
        round(mean / sd * k, 2) if sd else 0.0,
        round(mean / downside * k, 2) if downside else 0.0,
    )


@dataclass(frozen=True)
class TradeStats:
    trades: int
    wins: int
    losses: int
    win_rate_pct: Decimal
    profit_factor: Decimal | None  # None when there are no losing trades
    avg_win: Decimal
    avg_loss: Decimal
    expectancy: Decimal
    best: Decimal
    worst: Decimal
    longest_losing_streak: int
    avg_bars_held: Decimal


def trade_stats(trades: list[Trade]) -> TradeStats:
    closed = [t for t in trades if not t.is_open]
    pnls = [t.net_pnl for t in closed]
    wins = [p for p in pnls if p > 0]
    losses = [p for p in pnls if p <= 0]
    streak = longest = 0
    for p in pnls:
        streak = streak + 1 if p <= 0 else 0
        longest = max(longest, streak)
    n = len(closed)
    loss_sum = -sum(losses, ZERO)
    return TradeStats(
        trades=n,
        wins=len(wins),
        losses=len(losses),
        win_rate_pct=pct(Decimal(len(wins)), Decimal(n)),
        profit_factor=(sum(wins, ZERO) / loss_sum).quantize(TWO) if loss_sum > 0 else None,
        avg_win=paise(sum(wins, ZERO) / len(wins)) if wins else ZERO,
        avg_loss=paise(sum(losses, ZERO) / len(losses)) if losses else ZERO,
        expectancy=paise(sum(pnls, ZERO) / n) if n else ZERO,
        best=paise(max(pnls)) if pnls else ZERO,
        worst=paise(min(pnls)) if pnls else ZERO,
        longest_losing_streak=longest,
        avg_bars_held=(Decimal(sum(t.bars_held for t in closed)) / n).quantize(TWO) if n else ZERO,
    )


@dataclass(frozen=True)
class Summary:
    capital: Decimal
    final_equity: Decimal
    net_pnl: Decimal
    gross_pnl: Decimal
    charges: Charges
    return_pct: Decimal
    gross_return_pct: Decimal
    cagr_pct: Decimal
    max_drawdown: Decimal
    max_drawdown_pct: Decimal
    sharpe: float
    sortino: float
    calmar: Decimal | None
    exposure_pct: Decimal
    stats: TradeStats
    ambiguous: int
    resolved_by_intrabar: int
    ambiguous_best: Decimal  # net P&L if every ambiguous trade had gone our way
    ambiguous_worst: Decimal


def summarize(res: RunResult) -> Summary:
    eq = [p.equity for p in res.equity]
    final = eq[-1] if eq else res.capital
    charges = sum((t.charges for t in res.trades), Charges())
    net = final - res.capital
    gross = net + charges.total
    dd_abs, dd_pct = max_drawdown(eq)
    first = ist_day(res.equity[0].ts) if res.equity else date.today()
    last = ist_day(res.equity[-1].ts) if res.equity else first
    growth = cagr(res.capital, final, first, last)
    sharpe, sortino = sharpe_sortino(daily_closes(res.equity))
    swing = [(t.gross_pnl, t.alt_gross_pnl) for t in res.trades if t.alt_gross_pnl is not None]
    up = sum((max(a, b) - a for a, b in swing if b is not None), ZERO)
    down = sum((min(a, b) - a for a, b in swing if b is not None), ZERO)
    in_pos = sum(1 for p in res.equity if p.in_position)
    return Summary(
        capital=res.capital,
        final_equity=paise(final),
        net_pnl=paise(net),
        gross_pnl=paise(gross),
        charges=charges,
        return_pct=pct(net, res.capital),
        gross_return_pct=pct(gross, res.capital),
        cagr_pct=growth,
        max_drawdown=dd_abs,
        max_drawdown_pct=dd_pct,
        sharpe=sharpe,
        sortino=sortino,
        calmar=(growth / dd_pct).quantize(TWO) if dd_pct > 0 else None,
        exposure_pct=pct(Decimal(in_pos), Decimal(len(res.equity))),
        stats=trade_stats(res.trades),
        ambiguous=res.ambiguous,
        resolved_by_intrabar=res.resolved_by_intrabar,
        ambiguous_best=paise(net + up),
        ambiguous_worst=paise(net + down),
    )


@dataclass(frozen=True)
class BuyHold:
    return_pct: Decimal
    final_equity: Decimal


def buy_and_hold(
    candles: list[Candle], capital: Decimal, profile: BrokerProfile, product: Product = "CNC"
) -> BuyHold | None:
    """Buy at the first open with all capital, value at the last close (buy charges paid)."""
    if not candles or candles[0].open <= 0:
        return None
    first, last = candles[0], candles[-1]
    qty = int((capital / first.open).to_integral_value(ROUND_FLOOR))
    day = ist_day(first.ts)

    def cost(q: int) -> Decimal:
        return first.open * q + order_charges(profile, product, "buy", q, first.open, day).total

    while qty > 0 and cost(qty) > capital:
        qty -= 1
    final = capital - cost(qty) + qty * last.close
    return BuyHold(pct(final - capital, capital), paise(final))
