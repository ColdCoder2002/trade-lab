"""Position size for a new entry."""

from collections.abc import Callable
from decimal import ROUND_FLOOR, Decimal

from backend.analytics.backtest.settings import Sizing

ZERO = Decimal(0)


def _floor(v: Decimal) -> int:
    return int(v.to_integral_value(ROUND_FLOOR)) if v > 0 else 0


def quantity(
    rule: Sizing,
    *,
    price: Decimal,
    stop: Decimal | None,
    capital: Decimal,
    equity: Decimal,
    cash: Decimal,
    cost_of: Callable[[int], Decimal],
) -> int:
    """Shares to trade; never more than the cash can pay for, charges included.

    `cost_of(qty)` is the money needed to open `qty` shares (turnover + charges).
    """
    if price <= 0 or cash <= 0:
        return 0
    base = equity if rule.compounding else capital
    if rule.mode == "fixed_qty":
        qty = int(rule.value)
    elif rule.mode == "risk":
        per_share = abs(price - stop) if stop is not None else ZERO
        qty = _floor(base * rule.value / 100 / per_share) if per_share > 0 else 0
    else:
        budget = {
            "all_in": cash if rule.compounding else min(capital, cash),
            "fixed_amount": rule.value,
            "pct_capital": base * rule.value / 100,
        }[rule.mode]
        qty = _floor(min(budget, cash) / price)
    qty = min(qty, _floor(cash / price))
    while qty > 0 and cost_of(qty) > cash:
        # charges are a small share of turnover, so this takes a few steps at most
        over = cost_of(qty) - cash
        qty -= max(1, _floor(over / price))
    return max(qty, 0)
