"""Paper trading settings that follow broker / SEBI rules (dated, like other reference data)."""

from datetime import date
from decimal import Decimal

from backend.reference.versioned import Versioned

D = Decimal

OPENING_BALANCE = D(1000000)  # Rs 10 lakh virtual wallet (owner, 2026-11-25)

# Intraday (MIS) leverage on equity: SEBI peak margin needs ~20% upfront, so 5x.
MIS_LEVERAGE = Versioned(((date(2021, 9, 1), D(5)),))

# Market and SL-M fills from candles: price moves against us by this fraction.
SLIPPAGE = D("0.0005")

DEFAULT_BROKER = "angel_one"
