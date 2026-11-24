"""Charges for one executed order, the way a contract note shows them.

STT and stamp duty are rounded to the rupee, everything else to the paisa.
"""

from dataclasses import dataclass, fields
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from typing import Literal

from backend.reference import charges as rates
from backend.reference.brokers import Brokerage, BrokerProfile
from backend.reference.charges import Product

Side = Literal["buy", "sell"]
PAISA = Decimal("0.01")
RUPEE = Decimal(1)
ZERO = Decimal(0)


def paise(v: Decimal) -> Decimal:
    return v.quantize(PAISA, ROUND_HALF_UP)


def _pct(value: Decimal, pct: Decimal) -> Decimal:
    return value * pct / 100


@dataclass(frozen=True)
class Charges:
    brokerage: Decimal = ZERO
    stt: Decimal = ZERO
    exchange: Decimal = ZERO
    sebi: Decimal = ZERO
    stamp: Decimal = ZERO
    gst: Decimal = ZERO
    dp: Decimal = ZERO

    @property
    def total(self) -> Decimal:
        return sum((getattr(self, f.name) for f in fields(self)), ZERO)

    def __add__(self, other: "Charges") -> "Charges":
        return Charges(
            **{f.name: getattr(self, f.name) + getattr(other, f.name) for f in fields(self)}
        )


def brokerage(rule: Brokerage, turnover: Decimal) -> Decimal:
    if rule.flat is not None:
        return min(rule.flat, turnover)
    fee = max(_pct(turnover, rule.pct), rule.minimum) if rule.pct else ZERO
    if rule.cap is not None:
        fee = min(fee, rule.cap)
    return paise(fee)


def order_charges(
    profile: BrokerProfile, product: Product, side: Side, qty: int, price: Decimal, day: date
) -> Charges:
    turnover = price * qty
    if qty <= 0 or turnover <= 0:
        return Charges()
    stat = rates.STT_STAMP[product].at(day)
    brok = brokerage(profile.cnc if product == "CNC" else profile.mis, turnover)
    stt = _pct(turnover, stat.stt_buy if side == "buy" else stat.stt_sell)
    stamp = _pct(turnover, stat.stamp_buy) if side == "buy" else ZERO
    exchange = paise(_pct(turnover, rates.EXCHANGE.at(day)))
    sebi = paise(_pct(turnover, rates.SEBI.at(day)))
    dp = profile.dp_charge if product == "CNC" and side == "sell" else ZERO
    gst = paise(_pct(brok + exchange + sebi + dp, rates.GST.at(day)))
    return Charges(
        brokerage=brok,
        stt=stt.quantize(RUPEE, ROUND_HALF_UP),
        exchange=exchange,
        sebi=sebi,
        stamp=stamp.quantize(RUPEE, ROUND_HALF_UP),
        gst=gst,
        dp=dp,
    )
