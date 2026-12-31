"""Capital rules for the F&O paper wallet (owner 2026-12-02, "protect capital like big
traders"). Pure: the wallet's fills come in, a verdict comes out.

- Risk per trade: 1% of the trading capital; 0.5% while the wallet is 5%+ below its peak.
- No new trade after a loss of 2% today, 4% this week or 8% this month, or after 3 stop-losses
  in a row today, unless the user chose to keep trading after them; the loss limits always
  hold. (The 15-minute wait after a stop-loss was dropped, owner 2026-12-31.)
- Exits are always allowed; only orders that open or add to a position are stopped.
"""

from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal

from backend.reference import fno as rules

CAPITAL = rules.PAPER_OPENING - rules.PAPER_LOCKED  # Rs 10 lakh, all of it trades
RISK_PCT = Decimal(1)
REDUCED_RISK_PCT = Decimal("0.5")
DRAWDOWN_PCT = Decimal(5)  # below the peak: risk halves
DAY_LOSS_PCT = Decimal(2)
WEEK_LOSS_PCT = Decimal(4)
MONTH_LOSS_PCT = Decimal(8)
STOPS_IN_A_ROW = 3
ZERO = Decimal(0)


@dataclass(frozen=True)
class Close:
    """A fill that closed (part of) a position."""

    ts: int
    day: date
    pnl: Decimal  # before charges
    stop: bool  # a stop-loss exit


@dataclass(frozen=True)
class Gate:
    blocked: str | None  # why no new trade now, or None
    risk_pct: Decimal
    day_pnl: Decimal  # net of charges
    week_pnl: Decimal
    month_pnl: Decimal
    stops_in_a_row: int
    peak: Decimal  # highest trading equity reached (closed trades only)
    equity: Decimal  # trading capital + net P&L so far
    stops_block: bool = False  # blocked by the stop-losses alone: the user may go on
    keep_trading: bool = False  # the user's switch


def _rs(v: Decimal) -> str:
    return f"₹{v:,.0f}"


def check(
    closes: list[Close],
    charges_by_day: dict[date, Decimal],
    today: date,
    capital: Decimal = CAPITAL,
    keep_trading: bool = False,
) -> Gate:
    net_by_day: dict[date, Decimal] = dict.fromkeys(charges_by_day, ZERO)
    for c in closes:
        net_by_day[c.day] = net_by_day.get(c.day, ZERO) + c.pnl
    for d, ch in charges_by_day.items():
        net_by_day[d] -= ch
    equity = peak = capital
    for d in sorted(net_by_day):
        equity += net_by_day[d]
        peak = max(peak, equity)
    week_start = today - timedelta(days=today.weekday())
    day_pnl = net_by_day.get(today, ZERO)
    week = sum((v for d, v in net_by_day.items() if week_start <= d <= today), ZERO)
    month = sum(
        (v for d, v in net_by_day.items() if (d.year, d.month) == (today.year, today.month)), ZERO
    )
    streak = 0
    for c in sorted((c for c in closes if c.day == today), key=lambda c: c.ts, reverse=True):
        if not c.stop:
            break
        streak += 1
    risk = REDUCED_RISK_PCT if equity <= peak * (100 - DRAWDOWN_PCT) / 100 else RISK_PCT

    blocked: str | None = None
    stops_block = False
    if -day_pnl >= capital * DAY_LOSS_PCT / 100:
        blocked = f"Daily loss limit reached ({_rs(-day_pnl)}, limit 2%). No new trades today."
    elif -week >= capital * WEEK_LOSS_PCT / 100:
        blocked = f"Weekly loss limit reached ({_rs(-week)}, limit 4%). No new trades this week."
    elif -month >= capital * MONTH_LOSS_PCT / 100:
        blocked = (
            f"Monthly loss limit reached ({_rs(-month)}, limit 8%). Trading stops until next "
            "month: review your trades."
        )
    elif streak >= STOPS_IN_A_ROW and not keep_trading:
        stops_block = True
        blocked = "3 stop-losses in a row today. No new trades today."
    return Gate(
        blocked, risk, day_pnl, week, month, streak, peak, equity, stops_block, keep_trading
    )
