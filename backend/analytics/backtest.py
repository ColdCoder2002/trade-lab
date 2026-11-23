"""EMA crossover backtest (long only). Money stays in Decimal.

Signals are taken at the close and filled at the next day's open, so there is no lookahead.
No brokerage or taxes yet (Phase 2).
"""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal

TWO_DP = Decimal("0.01")


@dataclass(frozen=True)
class Bar:
    day: date
    open: Decimal
    close: Decimal


@dataclass(frozen=True)
class Trade:
    entry_day: date
    entry_price: Decimal
    exit_day: date
    exit_price: Decimal
    qty: int
    pnl: Decimal
    pnl_pct: Decimal
    is_open: bool


@dataclass(frozen=True)
class Result:
    capital: Decimal
    final_equity: Decimal
    total_return_pct: Decimal
    cagr_pct: Decimal
    max_drawdown_pct: Decimal
    win_rate_pct: Decimal
    buy_hold_return_pct: Decimal
    trades: list[Trade]
    fast: list[Decimal | None]
    slow: list[Decimal | None]


def ema(values: list[Decimal], n: int) -> list[Decimal | None]:
    """EMA seeded with the SMA of the first n values."""
    out: list[Decimal | None] = [None] * len(values)
    if n <= 0 or len(values) < n:
        return out
    k = Decimal(2) / (n + 1)
    prev = sum(values[:n], Decimal(0)) / n
    out[n - 1] = prev
    for i in range(n, len(values)):
        prev = (values[i] - prev) * k + prev
        out[i] = prev
    return out


def _pct(part: Decimal, whole: Decimal) -> Decimal:
    return (part / whole * 100).quantize(TWO_DP) if whole else Decimal(0)


def max_drawdown_pct(equity: list[Decimal]) -> Decimal:
    peak, worst = Decimal(0), Decimal(0)
    for value in equity:
        peak = max(peak, value)
        if peak:
            worst = max(worst, (peak - value) / peak)
    return (worst * 100).quantize(TWO_DP)


def cagr_pct(start: Decimal, end: Decimal, first: date, last: date) -> Decimal:
    years = (last - first).days / 365.25
    if years <= 0 or start <= 0 or end <= 0:
        return Decimal(0)
    return Decimal(str(((float(end) / float(start)) ** (1 / years) - 1) * 100)).quantize(TWO_DP)


def _trade(
    entry: tuple[date, Decimal], day: date, price: Decimal, qty: int, is_open: bool
) -> Trade:
    pnl = (price - entry[1]) * qty
    return Trade(
        entry_day=entry[0],
        entry_price=entry[1],
        exit_day=day,
        exit_price=price,
        qty=qty,
        pnl=pnl.quantize(TWO_DP),
        pnl_pct=_pct(price - entry[1], entry[1]),
        is_open=is_open,
    )


def run(
    bars: list[Bar], fast: int = 20, slow: int = 50, capital: Decimal = Decimal(100000)
) -> Result:
    if fast >= slow:
        raise ValueError("fast period must be shorter than slow period")
    closes = [b.close for b in bars]
    f, s = ema(closes, fast), ema(closes, slow)

    cash, qty = capital, 0
    entry: tuple[date, Decimal] | None = None
    pending: str | None = None
    trades: list[Trade] = []
    equity: list[Decimal] = []

    for i, bar in enumerate(bars):
        if pending == "buy" and qty == 0:
            q = int(cash // bar.open)
            if q > 0:
                qty, cash, entry = q, cash - q * bar.open, (bar.day, bar.open)
        elif pending == "sell" and qty > 0 and entry is not None:
            cash += qty * bar.open
            trades.append(_trade(entry, bar.day, bar.open, qty, is_open=False))
            qty, entry = 0, None
        pending = None

        fp, sp, fc, sc = (f[i - 1], s[i - 1], f[i], s[i]) if i else (None, None, None, None)
        if fp is not None and sp is not None and fc is not None and sc is not None:
            if fp <= sp and fc > sc:
                pending = "buy"
            elif fp >= sp and fc < sc:
                pending = "sell"

        equity.append(cash + qty * bar.close)

    if qty > 0 and entry is not None:
        last = bars[-1]
        trades.append(_trade(entry, last.day, last.close, qty, is_open=True))

    final = equity[-1] if equity else capital
    closed = [t for t in trades if not t.is_open]
    wins = sum(1 for t in closed if t.pnl > 0)
    bh = Decimal(0)
    if bars:
        bh_qty = int(capital // bars[0].open)
        bh = _pct((bars[-1].close - bars[0].open) * bh_qty, capital)

    return Result(
        capital=capital,
        final_equity=final.quantize(TWO_DP),
        total_return_pct=_pct(final - capital, capital),
        cagr_pct=cagr_pct(capital, final, bars[0].day, bars[-1].day) if bars else Decimal(0),
        max_drawdown_pct=max_drawdown_pct(equity),
        win_rate_pct=_pct(Decimal(wins), Decimal(len(closed))),
        buy_hold_return_pct=bh,
        trades=trades,
        fast=f,
        slow=s,
    )
