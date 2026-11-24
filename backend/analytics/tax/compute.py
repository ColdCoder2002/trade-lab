"""Estimated income tax per financial year (April-March) for closed trades.

- Delivery trades held more than 12 months are long-term (LTCG), otherwise short-term (STCG).
- Intraday trades are speculative business income, taxed at the slab rate.
- Capital gain = gross P&L - charges except STT (STT is not deductible). Speculative income
  uses the net P&L after all charges.
- Set-off: short-term losses reduce short-term then long-term gains; long-term losses reduce
  only long-term gains; speculative losses only speculative income. Unused losses carry
  forward (8 years, speculative 4).
- Losses go against the highest-rate gains first; the LTCG exemption too.
- Estimate only: surcharge, rebates, other income and grandfathering are ignored.
"""

from dataclasses import dataclass, field
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from typing import Literal

from backend.reference import tax as rules

Kind = Literal["stcg", "ltcg", "speculative"]
ZERO = Decimal(0)
PAISA = Decimal("0.01")


def _r(v: Decimal) -> Decimal:
    return v.quantize(PAISA, ROUND_HALF_UP)


def fy_start(day: date) -> int:
    return day.year if day.month >= 4 else day.year - 1


def fy_label(start: int) -> str:
    return f"{start}-{str(start + 1)[2:]}"


def is_long_term(buy: date, sell: date) -> bool:
    """Held for more than 12 months."""
    try:
        anniversary = buy.replace(year=buy.year + 1)
    except ValueError:  # 29 Feb
        anniversary = date(buy.year + 1, 3, 1)
    return sell > anniversary


@dataclass(frozen=True)
class TaxTrade:
    buy: date
    sell: date
    gain: Decimal  # taxable amount (negative = loss)
    kind: Kind


@dataclass
class _Loss:
    amount: Decimal
    year: int  # FY start it came from


@dataclass
class FyTax:
    fy: str
    stcg: Decimal = ZERO  # net short-term result of the year's trades
    ltcg: Decimal = ZERO
    speculative: Decimal = ZERO
    losses_used: Decimal = ZERO  # this and earlier years' losses set off
    exemption_used: Decimal = ZERO
    taxable_stcg: Decimal = ZERO
    taxable_ltcg: Decimal = ZERO
    taxable_speculative: Decimal = ZERO
    tax_stcg: Decimal = ZERO
    tax_ltcg: Decimal = ZERO
    tax_speculative: Decimal = ZERO
    cess: Decimal = ZERO
    total: Decimal = ZERO
    carry_forward: Decimal = ZERO  # losses left for later years
    rates: list[str] = field(default_factory=list)


@dataclass(frozen=True)
class TaxReport:
    years: list[FyTax]
    total: Decimal
    slab_pct: Decimal


def _use(pools: list[_Loss], need: Decimal) -> Decimal:
    """Take up to `need` from loss pools, oldest first; returns what was used."""
    used = ZERO
    for p in pools:
        take = min(p.amount, need - used)
        p.amount -= take
        used += take
        if used >= need:
            break
    pools[:] = [p for p in pools if p.amount > 0]
    return used


def _expire(pools: list[_Loss], year: int, keep: int) -> None:
    pools[:] = [p for p in pools if year - p.year <= keep]


def compute(trades: list[TaxTrade], slab_pct: Decimal = rules.DEFAULT_SLAB_PCT) -> TaxReport:
    by_year: dict[int, list[TaxTrade]] = {}
    for t in trades:
        by_year.setdefault(fy_start(t.sell), []).append(t)
    st_pool: list[_Loss] = []  # short-term losses (can offset STCG and LTCG)
    lt_pool: list[_Loss] = []  # long-term losses (LTCG only)
    sp_pool: list[_Loss] = []  # speculative losses
    years: list[FyTax] = []
    cess = rules.CESS_PCT / 100

    for y in range(min(by_year), max(by_year) + 1) if by_year else []:
        row = FyTax(fy=fy_label(y))
        items = by_year.get(y, [])
        _expire(st_pool, y, rules.CAPITAL_LOSS_CARRY_YEARS)
        _expire(lt_pool, y, rules.CAPITAL_LOSS_CARRY_YEARS)
        _expire(sp_pool, y, rules.SPECULATIVE_LOSS_CARRY_YEARS)

        # gains as (amount, rate) buckets so rate changes inside a year are respected
        st_gains: list[list[Decimal]] = []
        lt_gains: list[list[Decimal]] = []
        for t in items:
            r = rules.CAPITAL_GAINS.at(t.sell)
            if t.kind == "speculative":
                row.speculative += t.gain
            elif t.kind == "stcg":
                row.stcg += t.gain
                if t.gain > 0:
                    st_gains.append([t.gain, r.stcg_pct])
                else:
                    st_pool.append(_Loss(-t.gain, y))
            else:
                row.ltcg += t.gain
                if t.gain > 0:
                    lt_gains.append([t.gain, r.ltcg_pct])
                else:
                    lt_pool.append(_Loss(-t.gain, y))
        st_gains.sort(key=lambda g: g[1], reverse=True)
        lt_gains.sort(key=lambda g: g[1], reverse=True)

        # long-term losses -> long-term gains; short-term losses -> short-term, then long-term
        for g in lt_gains:
            used = _use(lt_pool, g[0])
            g[0] -= used
            row.losses_used += used
        for g in st_gains + lt_gains:
            used = _use(st_pool, g[0])
            g[0] -= used
            row.losses_used += used

        exemption = rules.CAPITAL_GAINS.at(date(y + 1, 3, 31)).ltcg_exemption
        for g in lt_gains:
            free = min(exemption - row.exemption_used, g[0])
            g[0] -= free
            row.exemption_used += free

        row.taxable_stcg = sum((g[0] for g in st_gains), ZERO)
        row.taxable_ltcg = sum((g[0] for g in lt_gains), ZERO)
        row.tax_stcg = _r(sum((g[0] * g[1] / 100 for g in st_gains), ZERO))
        row.tax_ltcg = _r(sum((g[0] * g[1] / 100 for g in lt_gains), ZERO))
        row.rates = sorted(
            {f"STCG {g[1]:g}%" for g in st_gains} | {f"LTCG {g[1]:g}%" for g in lt_gains}
        )

        if row.speculative > 0:
            used = _use(sp_pool, row.speculative)
            row.losses_used += used
            row.taxable_speculative = row.speculative - used
            row.tax_speculative = _r(row.taxable_speculative * slab_pct / 100)
        elif row.speculative < 0:
            sp_pool.append(_Loss(-row.speculative, y))

        base = row.tax_stcg + row.tax_ltcg + row.tax_speculative
        row.cess = _r(base * cess)
        row.total = base + row.cess
        row.carry_forward = sum((p.amount for p in st_pool + lt_pool + sp_pool), ZERO)
        years.append(row)

    return TaxReport(years, sum((r.total for r in years), ZERO), slab_pct)
