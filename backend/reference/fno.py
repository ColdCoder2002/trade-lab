"""F&O paper trading rules and statutory charges on NSE index options (dated, like the equity
tables). Add a new entry with its effective date when a rate changes; never edit an old one.
Rates as of 2026-12 (Angel One tariff + NSE / SEBI circulars); the owner confirms them.
"""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from backend.reference.versioned import Versioned

D = Decimal

OPENING_BALANCE = D(
    500000
)  # Rs 5 lakh trading capital: simulator wallet and backtests (2026-12-02)
# Paper wallet (owner, 2026-12-15): Rs 10 lakh, of which Rs 5 lakh stays locked (never usable),
# so Rs 5 lakh trades. There is no reset: profit and loss stay for good.
PAPER_OPENING = D("1000000.00")
PAPER_LOCKED = D("500000.00")

# Angel One: Rs 20 per executed F&O order.
BROKERAGE = Versioned(((date(2020, 1, 1), D(20)),))


@dataclass(frozen=True)
class OptionRates:
    """Percent of premium turnover unless noted."""

    stt_sell: Decimal  # on the sell side
    stt_exercise: Decimal  # on the intrinsic value of a long option exercised at expiry
    exchange: Decimal  # NSE transaction charge, both sides
    stamp_buy: Decimal


OPTIONS = Versioned(
    (
        (date(2023, 4, 1), OptionRates(D("0.0625"), D("0.125"), D("0.0495"), D("0.003"))),
        (date(2024, 10, 1), OptionRates(D("0.1"), D("0.125"), D("0.03503"), D("0.003"))),
    )
)

# Selling an option blocks margin. NSE SPAN + exposure for a Nifty option sale is roughly
# 8-10% of the strike value; the paper wallet blocks this share (approximate, labelled so).
SELL_MARGIN_PCT = Versioned(((date(2024, 1, 1), D(10)),))

# Market and stop fills from 1-minute candles: the price moves against us by this fraction
# (options are thinner than stocks). Live fills walk the real market depth instead.
SLIPPAGE = D("0.0025")

# Weekday of the Nifty weekly option expiry (0 = Monday): Thursday until NSE moved it to
# Tuesday from 1 Sep 2025. A holiday moves an expiry to the trading day before. Used where no
# recorded contract exists (the simulator and the backtest on older days).
WEEKLY_EXPIRY_WEEKDAY = Versioned(((date(2019, 1, 1), 3), (date(2025, 9, 1), 1)))
