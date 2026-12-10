"""When each piece of hand-kept reference data was last checked against its source.

After checking a source (even if nothing changed), set its date here in a small commit.
"""

from dataclasses import dataclass
from datetime import date


@dataclass(frozen=True)
class Source:
    key: str
    name: str
    verified_on: date
    max_age_days: int  # amber on /system and listed in the monthly issue after this
    where: str  # code to change
    check: str  # where to look


SOURCES: tuple[Source, ...] = (
    Source(
        "broker_charges",
        "Broker charges (Angel One, Zerodha, Groww)",
        date(2026, 11, 24),
        30,
        "backend/reference/brokers.py",
        "Each broker's pricing / charges page",
    ),
    Source(
        "statutory_charges",
        "Statutory charges (STT, stamp, exchange, SEBI, GST, DP)",
        date(2026, 11, 24),
        30,
        "backend/reference/charges.py",
        "NSE circulars, SEBI press releases, broker charge pages",
    ),
    Source(
        "tax",
        "Income tax on trading (STCG, LTCG, exemption, cess)",
        date(2026, 11, 24),
        120,
        "backend/reference/tax.py",
        "Union Budget (1 Feb) and the Finance Act",
    ),
    Source(
        "holidays",
        "NSE holiday calendar",
        date(2026, 11, 24),
        120,
        "backend/services/holidays.py + lib/nse-holidays.json",
        "NSE circular for the next year (usually December)",
    ),
    Source(
        "index_lists",
        "Index member lists and Nifty 50 weights",
        date(2026, 11, 18),
        200,
        "data/indices/ + backend/services/weights.py",
        "niftyindices.com after the March / September rebalancing",
    ),
    Source(
        "corporate_actions",
        "Splits / bonuses not adjusted by Angel",
        date(2026, 11, 24),
        60,
        "backend/reference/corporate_actions.py",
        "Split warnings in backtest reports, NSE corporate actions",
    ),
    Source(
        "smartapi",
        "Angel SmartAPI changes",
        date(2026, 11, 24),
        60,
        "backend/integrations/angel.py",
        "smartapi.angelbroking.com forum and docs",
    ),
    Source(
        "free_tiers",
        "Free-tier limits (Vercel Hobby, Supabase, GitHub Actions)",
        date(2026, 11, 24),
        90,
        "docs/PLAN.md (stack) + backend/services/storage.py",
        "Vercel, Supabase and GitHub pricing pages",
    ),
)
