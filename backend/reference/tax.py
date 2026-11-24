"""Income tax on share trading (India). Rates change with budgets: add a dated entry.

Capital gains rates follow the sale date; the LTCG exemption is per financial year, so it is
looked up with the year's last day (FY 2024-25 got the higher limit for the whole year).
"""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from backend.reference.versioned import Versioned

D = Decimal


@dataclass(frozen=True)
class CapitalGains:
    stcg_pct: Decimal  # listed shares held 12 months or less (STT paid)
    ltcg_pct: Decimal  # held more than 12 months
    ltcg_exemption: Decimal  # LTCG free of tax per financial year


CAPITAL_GAINS = Versioned(
    (
        (date(2018, 4, 1), CapitalGains(D(15), D(10), D(100000))),
        (date(2024, 7, 23), CapitalGains(D(20), D("12.5"), D(125000))),
    )
)

CESS_PCT = D(4)  # health and education cess on the tax
CAPITAL_LOSS_CARRY_YEARS = 8
SPECULATIVE_LOSS_CARRY_YEARS = 4  # intraday losses offset only intraday profits
DEFAULT_SLAB_PCT = D(30)  # intraday profit is business income taxed at the user's slab
