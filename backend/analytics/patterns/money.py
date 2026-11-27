"""Pattern trades in rupees: each trade is sized on its own (not compounding) from a fixed
capital, risking `risk_pct` of it at the stop (or the whole capital when there is no stop),
with the broker's real charges. Bearish patterns are priced as shorts (sell first) with
delivery charges: a backtest of the idea, not something the cash market lets you hold."""

from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from decimal import ROUND_FLOOR, Decimal

from backend.analytics.backtest.charges import Charges, Side, order_charges, paise
from backend.analytics.patterns.stats import Trade
from backend.reference.brokers import BrokerProfile

IST = timedelta(hours=5, minutes=30)
ZERO = Decimal(0)


def _d(v: float) -> Decimal:
    return paise(Decimal(repr(v)))


def _day(ts: int) -> date:
    return (datetime.fromtimestamp(ts, UTC) + IST).date()


@dataclass(frozen=True)
class Money:
    capital: Decimal = Decimal(100_000)
    risk_pct: Decimal = Decimal(1)


@dataclass(frozen=True)
class Priced:
    trade: Trade
    entry_ts: int
    exit_ts: int
    entry: Decimal
    exit: Decimal
    qty: int
    gross: Decimal
    charges: Charges
    net: Decimal

    @property
    def pct(self) -> Decimal:
        cost = self.entry * self.qty
        return (self.net / cost * 100).quantize(Decimal("0.01")) if cost else ZERO


def qty_for(m: Money, entry: Decimal, stop: Decimal | None) -> int:
    if entry <= 0:
        return 0
    cap = int((m.capital / entry).to_integral_value(ROUND_FLOOR))
    if stop is None or stop == entry:
        return cap
    by_risk = int((m.capital * m.risk_pct / 100 / abs(entry - stop)).to_integral_value(ROUND_FLOOR))
    return min(cap, by_risk)


def price(t: Trade, ts: list[int], m: Money, profile: BrokerProfile) -> Priced:
    entry, exit_ = _d(t.entry), _d(t.exit)
    stop = None if t.stop is None else _d(t.stop)
    qty = qty_for(m, entry, stop)
    e_ts, x_ts = ts[t.entry_i], ts[t.exit_i]
    first: Side = "buy" if t.bull else "sell"
    second: Side = "sell" if t.bull else "buy"
    ch = order_charges(profile, "CNC", first, qty, entry, _day(e_ts)) + order_charges(
        profile, "CNC", second, qty, exit_, _day(x_ts)
    )
    gross = (exit_ - entry) * qty * (1 if t.bull else -1)
    return Priced(t, e_ts, x_ts, entry, exit_, qty, gross, ch, gross - ch.total)


@dataclass(frozen=True)
class Totals:
    trades: int
    wins: int
    losses: int
    win_rate: Decimal | None
    gross_profit: Decimal  # sum of winning trades (net)
    gross_loss: Decimal  # sum of losing trades (net, negative)
    net: Decimal
    charges: Decimal
    avg_win: Decimal | None
    avg_loss: Decimal | None
    expectancy: Decimal | None  # average net per trade
    profit_factor: Decimal | None
    max_drawdown: Decimal  # deepest fall of the running net P&L, by exit date
    longest_losing_streak: int
    avg_bars: Decimal | None
    avg_days: Decimal | None


def _avg(xs: list[Decimal]) -> Decimal | None:
    return paise(sum(xs, ZERO) / len(xs)) if xs else None


def totals(rows: list[Priced]) -> Totals:
    nets = [p.net for p in rows]
    wins = [x for x in nets if x > 0]
    losses = [x for x in nets if x <= 0]
    gp, gl = sum(wins, ZERO), sum(losses, ZERO)
    run = peak = dd = ZERO
    streak = longest = 0
    for p in sorted(rows, key=lambda p: (p.exit_ts, p.entry_ts)):
        run += p.net
        peak = max(peak, run)
        dd = max(dd, peak - run)
        streak = streak + 1 if p.net <= 0 else 0
        longest = max(longest, streak)
    n = len(rows)
    return Totals(
        trades=n,
        wins=len(wins),
        losses=len(losses),
        win_rate=(Decimal(len(wins)) / n * 100).quantize(Decimal("0.1")) if n else None,
        gross_profit=gp,
        gross_loss=gl,
        net=gp + gl,
        charges=sum((p.charges.total for p in rows), ZERO),
        avg_win=_avg(wins),
        avg_loss=_avg(losses),
        expectancy=_avg(nets),
        profit_factor=(gp / -gl).quantize(Decimal("0.01")) if gl < 0 else None,
        max_drawdown=dd,
        longest_losing_streak=longest,
        avg_bars=(Decimal(sum(p.trade.bars_held for p in rows)) / n).quantize(Decimal("0.1"))
        if n
        else None,
        avg_days=(Decimal(sum((p.exit_ts - p.entry_ts) // 86400 for p in rows)) / n).quantize(
            Decimal("0.1")
        )
        if n
        else None,
    )
