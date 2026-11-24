from decimal import Decimal

import pytest
from pydantic import ValidationError

from backend.analytics.backtest.settings import Settings, Sizing
from backend.analytics.backtest.sizing import quantity

D = Decimal


def qty(
    rule: Sizing, price: int = 100, stop: int | None = None, cash: int = 100000, fee: int = 0
) -> int:
    return quantity(
        rule,
        price=D(price),
        stop=None if stop is None else D(stop),
        capital=D(100000),
        equity=D(cash),
        cash=D(cash),
        cost_of=lambda q: D(price) * q + (fee if q else 0),
    )


def test_modes() -> None:
    assert qty(Sizing(mode="all_in")) == 1000
    assert qty(Sizing(mode="fixed_qty", value=D(7))) == 7
    assert qty(Sizing(mode="fixed_amount", value=D(5000))) == 50
    assert qty(Sizing(mode="pct_capital", value=D(10))) == 100
    # risk 1% of 1,00,000 = 1000; entry 100, stop 95 -> 5 per share -> 200
    assert qty(Sizing(mode="risk", value=D(1)), stop=95) == 200


def test_cash_and_charges_cap_the_size() -> None:
    assert qty(Sizing(mode="fixed_qty", value=D(500)), cash=10000) == 100
    assert qty(Sizing(mode="all_in"), cash=10000, fee=10) == 99  # 100 shares + Rs 10 > cash
    assert qty(Sizing(mode="all_in"), cash=50) == 0


def test_compounding_uses_equity() -> None:
    grown = Sizing(mode="pct_capital", value=D(10), compounding=True)
    fixed = Sizing(mode="pct_capital", value=D(10), compounding=False)
    assert qty(grown, cash=200000) == 200
    assert qty(fixed, cash=200000) == 100


def test_risk_without_stop_distance_buys_nothing() -> None:
    assert qty(Sizing(mode="risk", value=D(1)), stop=100) == 0


def test_validation() -> None:
    with pytest.raises(ValidationError):
        Sizing(mode="pct_capital", value=D(150))
    with pytest.raises(ValidationError):
        Sizing(mode="fixed_qty", value=D("2.5"))
    with pytest.raises(ValidationError, match="stop-loss"):
        Settings(sizing=Sizing(mode="risk", value=D(1)))
    with pytest.raises(ValidationError, match="broker"):
        Settings(broker="nope")
