"""Straddle and strangle: a call and a put bought together on the weekly expiry day."""

from backend.fno.backtest.strategy import Context, PairRule, Signal, Strategy


def _none(ctx: Context) -> Signal | None:
    """A pair has no direction: it is bought by the clock (see PairRule)."""
    return None


PAIRS: tuple[Strategy, ...] = (
    Strategy(
        "expiry_straddle",
        "Expiry straddle",
        _none,
        "Expiry day 09:20: buys the ATM call and put, sells both together",
        pair=PairRule(width=0),
    ),
    Strategy(
        "expiry_strangle",
        "Expiry strangle",
        _none,
        "Expiry day 09:20: buys a call and a put 100 points away, sells both together",
        pair=PairRule(width=100),
    ),
)
