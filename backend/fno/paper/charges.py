"""Charges on one executed index-option order, contract-note style (Angel One + NSE)."""

from datetime import date
from decimal import ROUND_HALF_UP, Decimal

from backend.analytics.backtest.charges import Charges, paise
from backend.fno.paper.types import Role, Side
from backend.reference import charges as equity_rates
from backend.reference import fno as rates

RUPEE = Decimal(1)


def _pct(value: Decimal, pct: Decimal) -> Decimal:
    return value * pct / 100


def option_charges(
    side: Side, qty: int, price: Decimal, day: date, role: Role = "ENTRY"
) -> Charges:
    """Brokerage per order, STT on the sell side, NSE fee, SEBI fee, stamp duty on the buy side
    and GST. Expiry settlement: no brokerage; a long option settled in the money pays STT on
    its intrinsic value (an expiring worthless option pays nothing)."""
    turnover = price * qty
    if qty <= 0 or turnover <= 0:
        return Charges()
    r = rates.OPTIONS.at(day)
    if role == "SETTLE":
        if side != "sell":  # a short option bought back at expiry: no STT
            return Charges()
        return Charges(stt=_pct(turnover, r.stt_exercise).quantize(RUPEE, ROUND_HALF_UP))
    brok = min(rates.BROKERAGE.at(day), turnover)
    exchange = paise(_pct(turnover, r.exchange))
    sebi = paise(_pct(turnover, equity_rates.SEBI.at(day)))
    stt = _pct(turnover, r.stt_sell) if side == "sell" else Decimal(0)
    stamp = _pct(turnover, r.stamp_buy) if side == "buy" else Decimal(0)
    gst = paise(_pct(brok + exchange + sebi, equity_rates.GST.at(day)))
    return Charges(
        brokerage=brok,
        stt=stt.quantize(RUPEE, ROUND_HALF_UP),
        exchange=exchange,
        sebi=sebi,
        stamp=stamp.quantize(RUPEE, ROUND_HALF_UP),
        gst=gst,
    )
