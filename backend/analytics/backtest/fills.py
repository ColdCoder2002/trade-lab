"""Stop / target fills inside one candle (long shown; shorts are mirrored).

- Open already beyond the stop (gap) -> fill at the open, with slippage.
- Open already beyond the target -> fill at the open (a better price, no slippage).
- Stop and target both inside the bar -> finer candles decide when given (precise mode),
  else the OHLC path rule (open nearer the high = high came first) or stop first.
"""

from dataclasses import dataclass
from decimal import Decimal
from typing import Literal

from backend.analytics.backtest.charges import paise
from backend.analytics.backtest.settings import Accuracy
from backend.analytics.backtest.types import Candle, Side

Hit = Literal["stop", "target"]


@dataclass(frozen=True)
class Fill:
    price: Decimal
    hit: Hit
    ambiguous: bool = False
    alt_price: Decimal | None = None  # the other level, for best / worst ranges
    by_intrabar: bool = False
    gap: bool = False  # the candle opened beyond the level


def slipped(price: Decimal, side: Side, slip: Decimal, closing: bool) -> Decimal:
    """Market fill with slippage against us. Closing a long sells (lower); opening buys."""
    buying = (side == "long") != closing
    return paise(price * (1 + slip) if buying else price * (1 - slip))


def _gap(bar: Candle, side: Side, stop: Decimal | None, target: Decimal | None) -> Hit | None:
    s = 1 if side == "long" else -1
    if stop is not None and (bar.open - stop) * s <= 0:
        return "stop"
    if target is not None and (bar.open - target) * s >= 0:
        return "target"
    return None


def _touched(
    bar: Candle, side: Side, stop: Decimal | None, target: Decimal | None
) -> tuple[bool, bool]:
    if side == "long":
        return (stop is not None and bar.low <= stop, target is not None and bar.high >= target)
    return (stop is not None and bar.high >= stop, target is not None and bar.low <= target)


def check(
    bar: Candle,
    side: Side,
    stop: Decimal | None,
    target: Decimal | None,
    *,
    accuracy: Accuracy,
    same_bar: Literal["path", "conservative"],
    slip: Decimal,
    entered_at_open: bool = False,
    finer: list[Candle] | None = None,
) -> Fill | None:
    def stop_fill(price: Decimal) -> Decimal:
        return price if accuracy == "fast" else slipped(price, side, slip, closing=True)

    if accuracy != "fast" and not entered_at_open:
        gap = _gap(bar, side, stop, target)
        if gap == "stop":
            return Fill(stop_fill(bar.open), "stop", gap=True)
        if gap == "target":
            return Fill(bar.open, "target", gap=True)

    hit_stop, hit_target = _touched(bar, side, stop, target)
    if hit_stop and hit_target and stop is not None and target is not None:
        if accuracy == "precise" and finer:
            for i, sub in enumerate(finer):
                got = check(
                    sub,
                    side,
                    stop,
                    target,
                    accuracy="realistic",
                    same_bar=same_bar,
                    slip=slip,
                    entered_at_open=entered_at_open and i == 0,
                )
                if got is not None and not got.ambiguous:
                    return Fill(got.price, got.hit, by_intrabar=True)
                if got is not None:
                    return got  # still tied inside one finer candle
        high_first = (bar.high - bar.open) < (bar.open - bar.low)
        target_first = high_first if side == "long" else not high_first
        if accuracy == "fast" or same_bar == "conservative" or not target_first:
            return Fill(stop_fill(stop), "stop", ambiguous=True, alt_price=target)
        return Fill(target, "target", ambiguous=True, alt_price=stop_fill(stop))
    if hit_stop and stop is not None:
        return Fill(stop_fill(stop), "stop")
    if hit_target and target is not None:
        return Fill(target, "target")
    return None
