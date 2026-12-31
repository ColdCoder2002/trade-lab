"""The backtest engine: no look-ahead, ATM entry at the next open, stop / target / 15:15 exits,
1% risk sizing, one trade at a time, charges and R."""

from datetime import date
from decimal import Decimal
from itertools import pairwise

from backend.fno.backtest.engine import Rules, run_day
from backend.fno.backtest.strategy import Context, Signal, Strategy
from tests.fno.backtest.helpers import LOT, SQUARE_OFF, hm, idx, make, path

D = Decimal


def once(sig: Signal, at: int | None = None) -> Strategy:
    """Signals once a day, at the first 5-minute close from `at` on."""

    def decide(ctx: Context) -> Signal | None:
        if ctx.trades_today or (at is not None and ctx.now < at):
            return None
        return sig

    return Strategy("t", "Test", decide)


UP = Signal("CE", stop=D(25950), target=D(26100), reason="up")
DOWN = Signal("PE", stop=D(26050), target=D(25900), reason="down")


def test_strategy_sees_only_closed_candles() -> None:
    seen: list[Context] = []

    def spy(ctx: Context) -> Signal | None:
        seen.append(ctx)
        return None

    run_day(make(path({})), Strategy("s", "Spy", spy))
    assert seen[0].now == hm(9, 20) and len(seen[0].today) == 1
    assert all(c.ts + 300 <= ctx.now for ctx in seen for c in ctx.today)
    assert seen[-1].now == hm(14, 55)  # no new trade in the last 15 minutes
    assert len(seen[0].history) == 75 and seen[0].expiry_day is False


def test_levels_as_they_stood() -> None:
    snap = {
        "at": hm(9, 30),
        "levels": [{"kind": "ORH", "price": "26010.50"}, {"kind": "ROUND", "price": "26000"}],
        "day": {"kind": "Range", "reasons": []},
    }
    seen: dict[int, Context] = {}

    def spy(ctx: Context) -> Signal | None:
        seen[ctx.now] = ctx
        return None

    run_day(make(path({}), levels=[snap]), Strategy("s", "Spy", spy))
    assert seen[hm(9, 25)].level("ORH") is None and seen[hm(9, 25)].day_type == "Forming"
    assert seen[hm(9, 30)].level("ORH") == D("26010.50")
    assert seen[hm(9, 30)].day_type == "Range"


def test_target_hit_buys_atm_call_at_next_open() -> None:
    sd = make(path({idx(10, 0): 26100}))
    res = run_day(sd, once(UP, hm(9, 30)))
    (t,) = res.trades
    assert (t.side, t.strike, t.entry_ts, t.exit_kind) == ("CE", 26000, hm(9, 30), "TARGET")
    assert t.exit_ts == hm(10, 0)
    raw = sd.premium_at("26000CE", hm(9, 30), 26000.0)
    assert raw is not None and t.entry > raw  # paid slippage
    assert t.pnl > 0 and t.r > 0
    assert t.pnl == ((t.exit - t.entry) * t.qty - t.charges).quantize(D("0.01"))
    assert t.day_type == "Forming"  # no level snapshot in this packet: the day type is unknown


def test_stop_loses_about_one_r() -> None:
    res = run_day(make(path({idx(10, 0): 25950})), once(UP, hm(9, 30)))
    (t,) = res.trades
    assert t.exit_kind == "STOP"
    assert D("-1.2") < t.r < D(-1)  # 1R plus charges


def test_both_levels_in_one_minute_is_a_stop() -> None:
    i = idx(10, 0)
    sd = make(path({}), overrides={i: (26000, 26150, 25900, 26000)})
    (t,) = run_day(sd, once(UP, hm(9, 30))).trades
    assert t.exit_kind == "STOP" and t.exit_ts == hm(10, 0)


def test_gap_through_the_stop_exits_at_the_open() -> None:
    i = idx(10, 0)
    sd = make(path({i: 25900}), overrides={i: (25900, 25901, 25899, 25900)})
    (t,) = run_day(sd, once(UP, hm(9, 30))).trades
    assert t.exit_kind == "STOP" and t.r < D("-1.2")  # worse than planned


def test_put_mirrors() -> None:
    (t,) = run_day(make(path({idx(11, 0): 25900})), once(DOWN, hm(9, 30))).trades
    assert (t.side, t.exit_kind) == ("PE", "TARGET") and t.r > 0


def test_square_off_at_1515() -> None:
    (t,) = run_day(make(path({})), once(UP, hm(9, 30))).trades
    assert (t.exit_kind, t.exit_ts) == ("CLOSE", SQUARE_OFF)


def test_lots_from_one_percent_risk() -> None:
    (t,) = run_day(make(path({})), once(UP, hm(9, 30))).trades
    unit_risk = t.risk / t.qty
    assert t.qty == t.lots * LOT
    assert t.risk <= D(5000) < t.risk + unit_risk * LOT  # as many lots as 1% allows


def test_two_lots_from_2027_whatever_the_risk() -> None:
    sd = make(path({}))
    sd.day = date(2027, 1, 1)
    (t,) = run_day(sd, once(UP, hm(9, 30))).trades
    assert t.lots == 2 and t.qty == 2 * LOT
    assert t.r == (t.pnl / t.risk).quantize(D("0.01"))  # 1R is the risk of these 2 lots
    far = Signal("CE", stop=D(25000), target=D(27000))
    (t,) = run_day(sd, once(far, hm(9, 30)), Rules(capital=D(100000))).trades
    assert t.lots == 2  # never "too risky": auto buy takes it too


def test_too_risky_and_bad_levels_are_skipped() -> None:
    far = Signal("CE", stop=D(25000), target=D(27000))
    res = run_day(make(path({})), once(far, hm(9, 30)), Rules(capital=D(100000)))
    assert res.trades == [] and res.skipped["too_risky"] > 0
    wrong = Signal("CE", stop=D(26050), target=D(26100))
    res = run_day(make(path({})), once(wrong, hm(9, 30)))
    assert res.trades == [] and res.skipped["bad_levels"] > 0


def test_one_trade_at_a_time() -> None:
    def always(ctx: Context) -> Signal | None:
        c = ctx.last.close
        return Signal("CE", stop=c - 20, target=c + 20)

    moves = {idx(9, 40): 26030, idx(10, 0): 26000, idx(10, 30): 26040, idx(11, 0): 26010}
    trades = run_day(make(path(moves)), Strategy("a", "Always", always)).trades
    assert len(trades) >= 3
    for a, b in pairwise(trades):
        assert b.entry_ts >= a.exit_ts and (b.entry_ts - hm(9, 15)) % 300 == 0


def _snap(kind: str, levels: list[tuple[str, str]] | None = None) -> dict[str, object]:
    return {
        "at": hm(9, 30),
        "levels": [{"kind": k, "price": p} for k, p in levels or []],
        "day": {"kind": kind, "reasons": []},
    }


def test_counter_trend_signal_is_skipped() -> None:
    sd = make(path({idx(10, 0): 25900}), levels=[_snap("TREND_UP")])
    res = run_day(sd, once(DOWN, hm(9, 35)))
    assert res.trades == [] and res.skipped["counter_trend"] > 0
    sd = make(path({idx(10, 0): 26100}), levels=[_snap("TREND_UP")])
    (t,) = run_day(sd, once(UP, hm(9, 35))).trades
    assert t.day_type == "TREND_UP" and not t.early_trend


def test_breakout_before_the_turn_on_a_narrow_day_is_early_trend() -> None:
    from dataclasses import replace

    narrow = [("ORH", "26010"), ("ORL", "25990"), ("PDH", "26100"), ("PDL", "25900")]
    wide = [("ORH", "26090"), ("ORL", "25910"), ("PDH", "26100"), ("PDL", "25900")]
    brk = replace(once(UP, hm(9, 35)), kind="breakout")
    sd = make(path({idx(10, 0): 26100}), levels=[_snap("RANGE", narrow)])
    assert run_day(sd, brk).trades[0].early_trend
    assert not run_day(sd, once(UP, hm(9, 35))).trades[0].early_trend  # not a breakout
    sd = make(path({idx(10, 0): 26100}), levels=[_snap("RANGE", wide)])
    assert not run_day(sd, brk).trades[0].early_trend
