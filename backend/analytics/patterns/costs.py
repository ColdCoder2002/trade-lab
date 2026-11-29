"""Charges and slippage of one pattern trade, as % of what was paid at the entry.

Every trade is ₹1,00,000 of delivery (CNC) shares at the default broker's rates on the trade's
own days. Slippage: the entry (market at the open or a stop-buy) always, the exit unless it is a
target (a limit order). A trade still open is charged as if sold at its last close.
"""

from collections.abc import Sequence
from datetime import date, datetime
from decimal import Decimal
from zoneinfo import ZoneInfo

from backend.analytics.backtest.charges import order_charges
from backend.analytics.patterns.stats import Cost, Trade
from backend.reference.brokers import DEFAULT_PROFILE, PROFILES

IST = ZoneInfo("Asia/Kolkata")

TRADE_VALUE = 100_000  # rupees per trade
SLIPPAGE_PCT = 0.05  # per side that is not a limit order


def cost_pct(entry: float, exit_: float, entry_day: date, exit_day: date, target: bool) -> float:
    if entry <= 0 or exit_ <= 0:
        return 0.0
    qty = max(1, int(TRADE_VALUE // entry))
    profile = PROFILES[DEFAULT_PROFILE]
    buy = order_charges(profile, "CNC", "buy", qty, Decimal(str(round(entry, 2))), entry_day)
    sell = order_charges(profile, "CNC", "sell", qty, Decimal(str(round(exit_, 2))), exit_day)
    charges = float(buy.total + sell.total) / (entry * qty) * 100
    slip = SLIPPAGE_PCT * (1 if target else 2)
    return charges + slip


def coster(ts: Sequence[int]) -> Cost:
    """A `backtest` cost function for candles stamped `ts` (epoch seconds)."""

    def day(i: int) -> date:
        return datetime.fromtimestamp(ts[i], IST).date()

    def cost(t: Trade) -> float:
        return cost_pct(t.entry, t.exit, day(t.entry_i), day(t.exit_i), t.outcome == "target")

    return cost
