"""Statutory charges on NSE equity trades (percent of turnover unless noted).

Older entries are best-effort; current ones match the rates in force as of 2026-11.
Add a new entry with its effective date when a rate changes; never edit an old one.
"""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from typing import Literal

from backend.reference.versioned import Versioned

Product = Literal["CNC", "MIS"]
D = Decimal


@dataclass(frozen=True)
class Statutory:
    stt_buy: Decimal
    stt_sell: Decimal
    stamp_buy: Decimal


STT_STAMP: dict[Product, Versioned[Statutory]] = {
    "CNC": Versioned(
        (
            (date(2008, 6, 1), Statutory(D("0.125"), D("0.125"), D("0.015"))),
            (date(2013, 6, 1), Statutory(D("0.1"), D("0.1"), D("0.015"))),
        )
    ),
    "MIS": Versioned(((date(2008, 6, 1), Statutory(D("0"), D("0.025"), D("0.003"))),)),
}

# NSE transaction charge, both sides
EXCHANGE = Versioned(((date(2008, 6, 1), D("0.00325")), (date(2024, 10, 1), D("0.00297"))))

# SEBI turnover fee: Rs 15 per crore, Rs 10 per crore from June 2020
SEBI = Versioned(((date(2008, 6, 1), D("0.00015")), (date(2020, 6, 1), D("0.0001"))))

# GST (service tax before July 2017) on brokerage + exchange + SEBI fee (+ DP charge)
GST = Versioned(
    (
        (date(2008, 6, 1), D("12.36")),
        (date(2015, 6, 1), D("14")),
        (date(2015, 11, 15), D("14.5")),
        (date(2016, 6, 1), D("15")),
        (date(2017, 7, 1), D("18")),
    )
)
