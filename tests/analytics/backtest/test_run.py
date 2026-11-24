"""The backtest loop, checked by hand on tiny series.

Most tests switch charges off (monkeypatched) so the P&L is plain arithmetic;
`test_charges_flow_into_cash` checks the real charges path.
"""

from collections.abc import Sequence
from datetime import UTC, datetime
from decimal import Decimal

import pytest

from backend.analytics.backtest import run as engine
from backend.analytics.backtest.charges import Charges, order_charges
from backend.analytics.backtest.settings import Settings, Sizing
from backend.analytics.backtest.types import Candle, RunResult, Trade
from backend.analytics.strategy.risk import Breakeven, IndicatorExitTrail, PctTrail, Stop
from backend.reference.brokers import PROFILES

D = Decimal
DAY0 = int(datetime(2026, 1, 5, 3, 45, tzinfo=UTC).timestamp())  # Mon 09:15 IST
QTY10 = Sizing(mode="fixed_qty", value=D(10))
NO_SLIP = {"slippage_pct": D(0)}


@pytest.fixture
def free(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(engine, "order_charges", lambda *a, **k: Charges())


def daily(rows: list[tuple[float, float, float, float]]) -> list[Candle]:
    return [
        Candle(DAY0 + i * 86400, D(str(o)), D(str(h)), D(str(lo)), D(str(c)))
        for i, (o, h, lo, c) in enumerate(rows)
    ]


def flags(n: int, *at: int) -> list[bool]:
    return [i in at for i in range(n)]


def go(
    candles: list[Candle],
    entries: Sequence[int],
    exits: Sequence[int] = (),
    **settings: object,
) -> RunResult:
    s = Settings.model_validate({"sizing": QTY10} | NO_SLIP | settings)
    n = len(candles)
    return engine.run(candles, flags(n, *entries), flags(n, *exits), s)


FLAT = (100, 101, 99, 100)


def only(res: RunResult) -> Trade:
    assert len(res.trades) == 1
    return res.trades[0]


def test_signal_fills_at_next_open(free: None) -> None:
    c = daily(
        [
            FLAT,
            (100, 103, 99, 102),
            (104, 106, 103, 105),
            (105, 108, 104, 107),
            (106, 107, 105, 106),
            FLAT,
        ]
    )
    res = go(c, entries=[1], exits=[3])
    t = only(res)
    assert (t.entry_ts, t.entry_price, t.exit_ts, t.exit_price) == (
        c[2].ts,
        D(104),
        c[4].ts,
        D(106),
    )
    assert (t.exit_reason, t.gross_pnl, t.bars_held, t.qty) == ("SIGNAL", D(20), 2, 10)
    # equity: bar 2 = 1,000,000 - 1040 + 10 x 105
    assert [p.equity for p in res.equity][1:5] == [D(1000000), D(1000010), D(1000030), D(1000020)]
    assert [p.in_position for p in res.equity] == [False, False, True, True, False, False]


def test_stop_gap_and_target(free: None) -> None:
    c = daily([FLAT, FLAT, (90, 92, 88, 91), FLAT])
    t = only(go(c, entries=[0], stop_loss=Stop(kind="pct", value=5)))
    # entry 100 at bar 1, stop 95; bar 2 opens at 90 -> fill 90
    assert (t.exit_reason, t.exit_price, t.gross_pnl) == ("SL", D(90), D(-100))
    c = daily([FLAT, FLAT, (101, 112, 100, 111), FLAT])
    t = only(go(c, entries=[0], target=Stop(kind="pct", value=10)))
    assert (t.exit_reason, t.exit_price) == ("TARGET", D(110))


def test_stop_on_entry_bar(free: None) -> None:
    c = daily([FLAT, (100, 101, 94, 96), FLAT])
    t = only(go(c, entries=[0], stop_loss=Stop(kind="points", value=5)))
    assert (t.exit_reason, t.exit_price, t.exit_ts) == ("SL", D(95), c[1].ts)


def test_trailing_checks_old_stop_first(free: None) -> None:
    # bar 2 makes the new high 120 and also dips to 96: the old 95 stop still holds
    # then the 5% trail moves to 114; bar 3 dips to 113 -> out at 114
    c = daily([FLAT, FLAT, (101, 120, 96, 118), (118, 119, 113, 115), FLAT])
    t = only(go(c, entries=[0], stop_loss=Stop(kind="pct", value=5), trailing=PctTrail(value=5)))
    assert (t.exit_reason, t.exit_price, t.exit_ts) == ("TRAILING_SL", D(114), c[3].ts)


def test_breakeven(free: None) -> None:
    c = daily([FLAT, FLAT, (100, 104, 99.5, 103), (102, 103, 99, 100), FLAT])
    t = only(
        go(c, entries=[0], stop_loss=Stop(kind="pct", value=5), breakeven=Breakeven(trigger_pct=3))
    )
    assert (t.exit_reason, t.exit_price, t.gross_pnl) == ("TRAILING_SL", D(100), D(0))


def test_indicator_exit_at_next_open(free: None) -> None:
    # SMA 2 at bar 3 = (103 + 98) / 2 = 100.5 and the close 98 is below it -> out at bar 4 open
    c = daily([FLAT, FLAT, (101, 104, 100, 103), (102, 102, 97, 98), (97, 99, 96, 98), FLAT])
    t = only(go(c, entries=[0], trailing=IndicatorExitTrail(ma="sma", period=2)))
    assert (t.exit_reason, t.exit_price, t.exit_ts) == ("TRAILING_SL", D(97), c[4].ts)


def test_time_exit(free: None) -> None:
    c = daily([FLAT] * 7)
    t = only(go(c, entries=[0], max_hold_bars=2))
    # entered bar 1; at the close of bar 3 it has been held 2 bars -> out at bar 4 open
    assert (t.exit_reason, t.exit_ts, t.bars_held) == ("TIME", c[4].ts, 3)


def test_cooldown_after_stop(free: None) -> None:
    c = daily([FLAT, (100, 101, 94, 96), FLAT, FLAT, FLAT, FLAT])
    stop = Stop(kind="points", value=5)
    assert len(go(c, entries=[0, 1, 2], stop_loss=stop).trades) == 2  # re-enters at once
    res = go(c, entries=[0, 1, 2, 3], stop_loss=stop, cooldown_bars=2)
    # stopped on bar 1 -> signals on bars 1-3 ignored -> no second trade
    assert len(res.trades) == 1


def test_open_trade_at_end(free: None) -> None:
    c = daily([FLAT, FLAT, (100, 111, 99, 110)])
    t = only(go(c, entries=[0]))
    assert (t.is_open, t.exit_reason, t.exit_price, t.gross_pnl) == (
        True,
        "END_OF_DATA",
        D(110),
        D(100),
    )


def test_trading_window(free: None) -> None:
    c = daily([FLAT] * 6)
    s = Settings.model_validate({"sizing": QTY10} | NO_SLIP)
    res = engine.run(c, flags(6, 0, 3), flags(6), s, start=2, end=5)
    assert len(res.equity) == 3
    assert [t.entry_ts for t in res.trades] == [c[4].ts]  # signal before the window is ignored


def test_slippage_on_entry_and_signal_exit(free: None) -> None:
    c = daily([FLAT, FLAT, FLAT, FLAT])
    s = Settings(sizing=QTY10, slippage_pct=D("0.1"))
    res = engine.run(c, flags(4, 0), flags(4, 1), s)
    t = only(res)
    assert (t.entry_price, t.exit_price) == (D("100.10"), D("99.90"))


def test_charges_flow_into_cash() -> None:
    c = daily([FLAT, FLAT, FLAT, FLAT])
    res = engine.run(c, flags(4, 0), flags(4, 1), Settings(sizing=QTY10, slippage_pct=D(0)))
    t = only(res)
    angel = PROFILES["angel_one"]
    buy = order_charges(angel, "CNC", "buy", 10, D(100), engine.ist_day(c[1].ts))
    sell = order_charges(angel, "CNC", "sell", 10, D(100), engine.ist_day(c[2].ts))
    assert t.charges == buy + sell
    assert res.equity[-1].equity == D(1000000) - buy.total - sell.total
    assert t.net_pnl == -(buy.total + sell.total)


def test_short_needs_intraday() -> None:
    with pytest.raises(ValueError, match="intraday"):
        engine.run([], [], [], Settings(), side="short", product="CNC")


# ---------- intraday (MIS) ----------


def quarter(day: int, rows: list[tuple[str, float, float, float, float]]) -> list[Candle]:
    out = []
    for hhmm, o, h, lo, c in rows:
        hh, mm = int(hhmm[:2]), int(hhmm[3:])
        ts = DAY0 + day * 86400 + (hh * 60 + mm - 555) * 60
        out.append(Candle(ts, D(str(o)), D(str(h)), D(str(lo)), D(str(c))))
    return out


def mis(
    candles: list[Candle],
    entries: Sequence[int],
    exits: Sequence[int] = (),
    side: str = "long",
    **kw: object,
) -> RunResult:
    s = Settings.model_validate({"sizing": QTY10} | NO_SLIP | kw)
    n = len(candles)
    return engine.run(candles, flags(n, *entries), flags(n, *exits), s, side=side, product="MIS")  # type: ignore[arg-type]


def test_square_off_at_1515(free: None) -> None:
    c = quarter(0, [("15:00", 100, 101, 99, 100), ("15:15", 102, 103, 101, 102)])
    c = quarter(0, [("14:45", 100, 101, 99, 100)]) + c
    t = only(mis(c, entries=[0]))
    assert (t.entry_price, t.exit_reason, t.exit_price, t.exit_ts) == (
        D(100),
        "SQUAREOFF",
        D(102),
        c[2].ts,
    )


def test_session_end_closes_without_a_1515_candle(free: None) -> None:
    c = quarter(0, [("14:30", 100, 101, 99, 100), ("14:45", 100, 105, 99, 104)])
    c += quarter(1, [("09:15", 110, 111, 109, 110)])
    t = only(mis(c, entries=[0]))
    assert (t.exit_reason, t.exit_price, t.exit_ts) == ("SQUAREOFF", D(104), c[1].ts)


def test_late_signal_does_not_carry_to_next_day(free: None) -> None:
    c = quarter(0, [("14:45", 100, 101, 99, 100), ("15:00", 100, 101, 99, 100)])
    c += quarter(1, [("09:15", 110, 111, 109, 110), ("09:30", 110, 111, 109, 110)])
    assert mis(c, entries=[1]).trades == []


def test_short_intraday(free: None) -> None:
    c = quarter(
        0, [("10:00", 100, 101, 99, 100), ("10:15", 100, 101, 95, 96), ("10:30", 96, 97, 94, 95)]
    )
    res = mis(c, entries=[0], exits=[1], side="short")
    t = only(res)
    assert (t.side, t.entry_price, t.exit_price, t.gross_pnl) == ("short", D(100), D(96), D(40))
    # equity while short: cash 1,000,000 + 1000 proceeds - 10 x close 96 at bar 1
    assert res.equity[1].equity == D(1000040)


def test_precise_mode_uses_finer_candles(free: None) -> None:
    c = daily([FLAT, FLAT, (100, 104, 94, 100), FLAT])
    finer = quarter(1, [("09:15", 100, 100.5, 94.5, 95), ("09:30", 95, 104, 95, 100)])
    s = Settings(
        sizing=QTY10,
        slippage_pct=D(0),
        accuracy="precise",
        stop_loss=Stop(kind="points", value=5),
        target=Stop(kind="points", value=3),
    )
    res = engine.run(
        c, flags(4, 0), flags(4), s, intrabar=lambda b: finer if b.ts == c[2].ts else None
    )
    t = only(res)
    assert (t.exit_reason, t.exit_price, t.ambiguous) == ("SL", D(95), False)
    assert res.resolved_by_intrabar == 1
    s2 = s.model_copy(update={"accuracy": "realistic"})
    res2 = engine.run(c, flags(4, 0), flags(4), s2)
    assert (only(res2).exit_reason, res2.ambiguous) == ("TARGET", 1)  # path rule: high first
    assert only(res2).alt_gross_pnl == D(-50)
