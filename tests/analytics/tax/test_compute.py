"""Estimated tax checked by hand."""

from datetime import date
from decimal import Decimal

from backend.analytics.tax.compute import TaxTrade, compute, fy_label, fy_start, is_long_term

D = Decimal


def st(sell: date, gain: int) -> TaxTrade:
    return TaxTrade(sell, sell, D(gain), "stcg")


def lt(sell: date, gain: int) -> TaxTrade:
    return TaxTrade(date(sell.year - 2, 1, 2), sell, D(gain), "ltcg")


def test_financial_years_and_holding() -> None:
    assert fy_start(date(2025, 3, 31)) == 2024 and fy_start(date(2025, 4, 1)) == 2025
    assert fy_label(2024) == "2024-25"
    assert not is_long_term(date(2024, 1, 10), date(2025, 1, 10))  # exactly 12 months
    assert is_long_term(date(2024, 1, 10), date(2025, 1, 11))
    assert is_long_term(date(2024, 2, 29), date(2025, 3, 2))


def test_stcg_rate_follows_the_sale_date() -> None:
    # after 23 Jul 2024: 20% + 4% cess; before: 15%
    new = compute([st(date(2025, 6, 1), 100000)]).years[0]
    assert (new.tax_stcg, new.cess, new.total) == (D(20000), D(800), D(20800))
    old = compute([st(date(2024, 5, 10), 50000)]).years[0]
    assert (old.tax_stcg, old.total) == (D(7500), D(7800))


def test_ltcg_exemption() -> None:
    # FY 2024-25: Rs 1.25L exempt for the whole year, then 12.5%
    y = compute([lt(date(2025, 1, 10), 200000)]).years[0]
    assert (y.exemption_used, y.taxable_ltcg, y.tax_ltcg, y.total) == (
        D(125000),
        D(75000),
        D(9375),
        D(9750),
    )


def test_set_off_inside_a_year() -> None:
    # LTCL 10k -> LTCG 140k; STCL 20k -> STCG (20% beats 12.5%) -> 30k; exemption 125k -> LTCG 15k
    y = compute(
        [
            st(date(2025, 6, 1), 50000),
            st(date(2025, 7, 1), -20000),
            lt(date(2025, 8, 1), 150000),
            lt(date(2025, 9, 1), -10000),
        ]
    ).years[0]
    assert (y.taxable_stcg, y.taxable_ltcg, y.losses_used) == (D(30000), D(15000), D(30000))
    assert y.total == D(8190)  # 6000 + 1875 = 7875, + 4% = 8190


def test_losses_carry_forward() -> None:
    r = compute([st(date(2024, 9, 1), -40000), st(date(2025, 6, 1), 100000)])
    first, second = r.years
    assert (first.total, first.carry_forward) == (D(0), D(40000))
    assert (second.taxable_stcg, second.losses_used, second.total) == (D(60000), D(40000), D(12480))
    assert r.total == D(12480)


def test_long_term_loss_cannot_offset_short_term_gain() -> None:
    y = compute([lt(date(2025, 6, 1), -50000), st(date(2025, 7, 1), 50000)]).years[0]
    assert (y.taxable_stcg, y.carry_forward) == (D(50000), D(50000))


def test_speculative_income() -> None:
    trades = [
        TaxTrade(date(2024, 6, 1), date(2024, 6, 1), D(-10000), "speculative"),
        TaxTrade(date(2025, 6, 1), date(2025, 6, 1), D(50000), "speculative"),
    ]
    r = compute(trades, slab_pct=D(30))
    assert r.years[0].total == 0 and r.years[0].carry_forward == D(10000)
    # 50k - 10k carried = 40k at 30% = 12,000 + 4% = 12,480
    assert (r.years[1].taxable_speculative, r.years[1].total) == (D(40000), D(12480))


def test_speculative_loss_expires_after_four_years() -> None:
    trades = [
        TaxTrade(date(2019, 6, 1), date(2019, 6, 1), D(-10000), "speculative"),
        TaxTrade(date(2024, 6, 1), date(2024, 6, 1), D(10000), "speculative"),
    ]
    assert compute(trades).years[-1].taxable_speculative == D(10000)


def test_no_trades() -> None:
    assert compute([]).total == 0
