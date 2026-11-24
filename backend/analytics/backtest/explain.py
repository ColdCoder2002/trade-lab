"""Plain-language reasons for each trade's entry and exit."""

from dataclasses import dataclass
from decimal import Decimal

from backend.analytics.backtest.types import Candle, Trade
from backend.analytics.strategy import describe
from backend.analytics.strategy.schema import Strategy
from backend.analytics.strategy.signals import Evaluator


def rs(v: Decimal | None) -> str:
    return "n/a" if v is None else f"₹{v:,.2f}"


def _pct(a: Decimal, b: Decimal) -> str:
    return f"{abs((a / b - 1) * 100):.1f}%" if b else "0%"


@dataclass(frozen=True)
class Reasons:
    entry: list[str]
    exit: list[str]


def explain(
    t: Trade, strategy: Strategy, ev: Evaluator, candles: list[Candle], index: dict[int, int]
) -> Reasons:
    long = t.side == "long"
    i = index[t.entry_ts]
    signal_i = i - 1
    entry = [
        "Signal on the close of the previous candle; "
        f"bought at this candle's open {rs(t.entry_price)}."
    ]
    entry += describe.why(strategy.entry, ev, signal_i)
    if t.initial_stop is not None:
        entry.append(
            f"Stop-loss set at {rs(t.initial_stop)} ({_pct(t.initial_stop, t.entry_price)} away)."
        )
    if t.target is not None:
        entry.append(f"Target set at {rs(t.target)} ({_pct(t.target, t.entry_price)} away).")

    j = index[t.exit_ts]
    bar = candles[j]
    up_word = "high" if long else "low"
    reason = t.exit_reason
    if reason == "SIGNAL":
        exit = ["Sell signal on the previous close; sold at this candle's open."]
        exit += describe.why(strategy.exit, ev, j - 1)
    elif reason == "TARGET":
        exit = [
            f"Opened at {rs(bar.open)}, already past the target {rs(t.target)}: sold at the open."
            if t.gap
            else f"Target {rs(t.target)} reached "
            f"({_pct(t.target or t.exit_price, t.entry_price)} from the buy price)."
        ]
    elif reason in ("SL", "TRAILING_SL"):
        kind = "stop-loss" if reason == "SL" else "trailing stop"
        if t.gap:
            exit = [
                f"Opened at {rs(bar.open)}, beyond the {kind} {rs(t.stop)} (a gap): "
                "sold at the open."
            ]
        else:
            exit = [f"Price touched the {kind} at {rs(t.stop)}; sold there (minus slippage)."]
        if reason == "TRAILING_SL":
            if t.stop is not None and t.initial_stop is not None:
                exit.append(
                    f"The stop had moved from {rs(t.initial_stop)} to {rs(t.stop)} after the best "
                    f"{up_word} of {rs(t.best_price)}."
                )
            else:
                exit.append(
                    "The trailing rule said to exit (the close crossed its moving average)."
                )
    elif reason == "TIME":
        exit = [f"Held for the maximum {t.bars_held} candles; sold at the open."]
    elif reason == "SQUAREOFF":
        exit = ["Intraday position closed at the 15:15 square-off (or the session's last candle)."]
    else:
        exit = [f"Still open when the test ended; valued at the last close {rs(t.exit_price)}."]
    if t.ambiguous:
        exit.append(
            "Stop and target were both inside this candle; the OHLC path decided which came first."
        )
    return Reasons(entry, exit)
