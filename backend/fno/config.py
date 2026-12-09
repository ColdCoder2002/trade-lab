"""F&O settings. Underlyings come from here, so adding Bank Nifty later is config only."""

from dataclasses import dataclass
from datetime import date


@dataclass(frozen=True)
class Underlying:
    key: str  # name in Angel's scrip master ("NIFTY")
    label: str
    index_token: str  # Angel NSE index token
    history_from: date  # oldest index candles we keep (train 2021-24, test 2025-26)


UNDERLYINGS: tuple[Underlying, ...] = (
    Underlying("NIFTY", "Nifty 50", "99926000", date(2021, 1, 1)),
)
BY_KEY = {u.key: u for u in UNDERLYINGS}

VIX_TOKEN = "99926017"  # noqa: S105 (public Angel index id)
VIX_FROM = date(2021, 1, 1)

FUTURES_RECORDED = 2  # near and next month
FUTURES_BACK_DAYS = 100  # Angel serves a live contract's history only (none after expiry)
OPTION_STRIKES_EACH_SIDE = 10  # ATM +/- 10 strikes, CE + PE
# a strike new to the ATM window also gets its last week (missed runs; a fresh ATM strike)
OPTION_BACK_DAYS = 7

LIVE_STRIKES_EACH_SIDE = 10  # live chain: ATM +/- 10 strikes (one Angel quote call)
RISK_FREE_RATE = 0.065  # yearly, for IV and Greeks (approx. 91-day T-bill)
