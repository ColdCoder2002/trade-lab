"""Paper trading settings that follow broker / SEBI rules (dated, like other reference data)."""

from datetime import date
from decimal import Decimal

from backend.reference.versioned import Versioned

D = Decimal

OPENING_BALANCE = D(1000000)  # Rs 10 lakh virtual wallet (owner, 2026-11-25)

# Intraday (MIS) leverage on equity: SEBI peak margin needs ~20% upfront, so 5x.
MIS_LEVERAGE = Versioned(((date(2021, 9, 1), D(5)),))

# MTF (margin trading facility), Angel One as of 2026-11 (angelone.in/margin-trading-facility):
# up to 4x, interest 0.041% a day (14.97% a year) on the funded part from the buy day to the day
# before the sell, pledge Rs 20 + GST per buy. Owner confirmed 2026-11-27.
MTF_LEVERAGE = Versioned(((date(2021, 9, 1), D(4)),))  # the cap; each stock: 100 / NSE margin %
# MTF only on liquid ("Group I") stocks; NSE has no public Group I list, so: Nifty Total Market
# members whose NSE margin (VaR + ELM) is under this %. 100% = trade-to-trade / surveillance.
MTF_MAX_MARGIN = D(50)
MTF_DAILY_RATE = Versioned(((date(2024, 1, 1), D("0.00041")),))
MTF_PLEDGE = Versioned(((date(2024, 1, 1), D(20)),))

# Guard rails for buys from the Signal Board and the strategy auto-trader (plan, 2026-11-24).
GUARD_MAX_OPEN = 10  # stocks held or with a pending buy
GUARD_MAX_PER_SECTOR = 3  # by industry
GUARDED_SOURCES = frozenset({"board", "auto"})

# Market and SL-M fills from candles: price moves against us by this fraction.
SLIPPAGE = D("0.0005")

DEFAULT_BROKER = "angel_one"
