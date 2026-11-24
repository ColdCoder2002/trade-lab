"""Plain-language trade reasons."""

from collections.abc import Sequence
from decimal import Decimal

from pydantic import TypeAdapter

from backend.analytics.backtest import run as engine
from backend.analytics.backtest.explain import Reasons, explain
from backend.analytics.backtest.settings import Settings, Sizing
from backend.analytics.backtest.types import Trade
from backend.analytics.strategy import describe
from backend.analytics.strategy.library import cross_down, cross_up, ind, px
from backend.analytics.strategy.risk import PctTrail, Stop
from backend.analytics.strategy.schema import Operand
from backend.analytics.strategy.signals import Evaluator
from tests.analytics.backtest.test_run import FLAT, daily
from tests.helpers import closes_data, make_strategy

D = Decimal


Row = tuple[float, float, float, float]


def run(
    rows: Sequence[Row], strategy_rows: list[float], **kw: object
) -> tuple[list[Reasons], list[Trade]]:
    cs = daily(list(rows))
    st = make_strategy(cross_up(px(), ind("sma", period=2)), cross_down(px(), ind("sma", period=2)))
    ev = Evaluator(closes_data(strategy_rows, [c.ts for c in cs]))
    entries = [v is True for v in ev.rule(st.entry)]
    exits = [v is True for v in ev.rule(st.exit)]
    s = Settings.model_validate(
        {"sizing": Sizing(mode="fixed_qty", value=D(10)), "slippage_pct": D(0)} | kw
    )
    res = engine.run(cs, entries, exits, s)
    index = {c.ts: i for i, c in enumerate(cs)}
    return [explain(t, st, ev, cs, index) for t in res.trades], res.trades


def test_describe_rules() -> None:
    def text(raw: dict[str, object]) -> str:
        return describe.operand(TypeAdapter(Operand).validate_python(raw))

    assert text(ind("ema", period=20)) == "EMA(20)"
    assert text(ind("macd", "signal")) == "MACD(12, 26, 9) signal"
    assert text(ind("sma", source="volume", period=20, factor=1.5)) == "1.5 x SMA(20) of volume"
    assert text(px("high", shift=1)) == "High 1 bar ago"


def test_signal_entry_and_exit_with_values() -> None:
    # closes 10, 9, 11 -> close crosses above SMA 2 on candle 2 (9 -> 11 vs 9.5 -> 10)
    closes = [10.0, 9, 11, 12, 10, 10, 10]
    why, trades = run([FLAT] * 7, closes)
    assert "Close crossed above SMA(2) (9 -> 11; 9.5 -> 10)" in why[0].entry
    assert trades[0].exit_reason == "SIGNAL"
    assert why[0].exit[0].startswith("Sell signal")
    assert any("crossed below SMA(2)" in line for line in why[0].exit)


def test_stop_gap_and_trailing_reasons() -> None:
    closes = [10.0, 9, 11, 12, 13, 14, 15]
    # bought at candle 3's open (100); candle 4 opens at 90, below the 95 stop
    rows: list[Row] = [FLAT, FLAT, FLAT, FLAT, (90, 92, 88, 91), FLAT, FLAT]
    why, trades = run(rows, closes, stop_loss=Stop(kind="pct", value=5))
    assert trades[0].exit_reason == "SL" and trades[0].gap
    assert "a gap" in why[0].exit[0] and "₹95.00" in why[0].exit[0]
    assert any("Stop-loss set at ₹95.00 (5.0% away)" in line for line in why[0].entry)

    rows = [FLAT, FLAT, FLAT, FLAT, (101, 120, 100, 118), (118, 119, 113, 115), FLAT]
    why, trades = run(rows, closes, stop_loss=Stop(kind="pct", value=5), trailing=PctTrail(value=5))
    assert trades[0].exit_reason == "TRAILING_SL"
    assert "moved from ₹95.00 to ₹114.00 after the best high of ₹120.00" in why[0].exit[1]
