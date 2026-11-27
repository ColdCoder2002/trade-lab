"""Indices we track. Member lists come from niftyindices.com CSVs in data/indices/."""

from dataclasses import dataclass
from typing import Literal

IndexKind = Literal["broad", "sector"]


@dataclass(frozen=True)
class IndexDef:
    symbol: str  # our key, used in URLs
    name: str
    token: str  # Angel NSE index token (public id)
    csv: str | None  # member list file in data/indices, if any
    kind: IndexKind


INDICES: tuple[IndexDef, ...] = (
    IndexDef("NIFTY50", "Nifty 50", "99926000", "ind_nifty50list.csv", "broad"),
    IndexDef("BANKNIFTY", "Nifty Bank", "99926009", "ind_niftybanklist.csv", "sector"),
    IndexDef("NIFTYNXT50", "Nifty Next 50", "99926013", "ind_niftynext50list.csv", "broad"),
    IndexDef("NIFTY100", "Nifty 100", "99926012", None, "broad"),
    IndexDef("NIFTYMID100", "Nifty Midcap 100", "99926011", "ind_niftymidcap100list.csv", "broad"),
    IndexDef("NIFTYMID150", "Nifty Midcap 150", "99926060", "ind_niftymidcap150list.csv", "broad"),
    IndexDef(
        "NIFTYSML250", "Nifty Smallcap 250", "99926062", "ind_niftysmallcap250list.csv", "broad"
    ),
    IndexDef("NIFTY500", "Nifty 500", "99926004", "ind_nifty500list.csv", "broad"),
    IndexDef("INDIAVIX", "India VIX", "99926017", None, "broad"),
    IndexDef("NIFTYIT", "Nifty IT", "99926008", "ind_niftyitlist.csv", "sector"),
    IndexDef(
        "FINNIFTY", "Nifty Financial Services", "99926037", "ind_niftyfinancelist.csv", "sector"
    ),
    IndexDef(
        "NIFTYPVTBANK", "Nifty Private Bank", "99926047", "ind_nifty_privatebanklist.csv", "sector"
    ),
    IndexDef("NIFTYPSUBANK", "Nifty PSU Bank", "99926025", "ind_niftypsubanklist.csv", "sector"),
    IndexDef("NIFTYAUTO", "Nifty Auto", "99926029", "ind_niftyautolist.csv", "sector"),
    IndexDef("NIFTYPHARMA", "Nifty Pharma", "99926023", "ind_niftypharmalist.csv", "sector"),
    IndexDef("NIFTYFMCG", "Nifty FMCG", "99926021", "ind_niftyfmcglist.csv", "sector"),
    IndexDef("NIFTYMETAL", "Nifty Metal", "99926030", "ind_niftymetallist.csv", "sector"),
    IndexDef("NIFTYENERGY", "Nifty Energy", "99926020", "ind_niftyenergylist.csv", "sector"),
    IndexDef("NIFTYREALTY", "Nifty Realty", "99926018", "ind_niftyrealtylist.csv", "sector"),
    IndexDef("NIFTYINFRA", "Nifty Infra", "99926019", "ind_niftyinfralist.csv", "sector"),
    IndexDef("NIFTYMEDIA", "Nifty Media", "99926031", "ind_niftymedialist.csv", "sector"),
    IndexDef(
        "NIFTYCONSUMPTION",
        "Nifty Consumption",
        "99926036",
        "ind_niftyconsumptionlist.csv",
        "sector",
    ),
)

BY_SYMBOL = {i.symbol: i for i in INDICES}

# Industry-only lists: they widen the Nifty 500 "Industry" column to the 750 stocks of Nifty
# Total Market (no membership is stored for them).
COVERAGE: tuple[str, ...] = ("ind_niftytotalmarket_list.csv",)

# Theme lists that name a finer sector than NSE's broad industry (HAL, BEL and BDL are filed
# under Capital Goods, banks under Financial Services). Members get the label; later wins.
THEMES: tuple[tuple[str, tuple[str, ...]], ...] = (
    (
        "Banks",
        ("ind_niftybanklist.csv", "ind_nifty_privatebanklist.csv", "ind_niftypsubanklist.csv"),
    ),
    ("Defence", ("ind_niftyindiadefence_list.csv",)),
)
