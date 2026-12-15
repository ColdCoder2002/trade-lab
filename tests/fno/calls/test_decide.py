"""Live calls, pure part: picking a signal, exits, lots, premiums, messages, context."""

from datetime import date, datetime, timedelta
from decimal import Decimal

from backend.fno.backtest.strategy import Context, Signal, Strategy
from backend.fno.calls import decide
from backend.services.series import Bar
from tests.fno.paper.helpers import DAY, IST, at

D = Decimal


def strat(key: str, sig: Signal | None) -> Strategy:
    return Strategy(key, key.upper(), lambda ctx: sig)


CTX = Context(day=DAY, now=at(10, 0), today=(), history=())


def test_pick_first_signal_and_agreement() -> None:
    up = Signal("CE", D(100), D(140))
    p = decide.pick(
        [strat("a", None), strat("b", up), strat("c", up)], {"a": CTX, "b": CTX, "c": CTX}
    )
    assert p is not None and [s.key for s in p.strategies] == ["b", "c"] and p.signal == up


def test_opposite_signals_cancel() -> None:
    up, down = Signal("CE", D(100), D(140)), Signal("PE", D(140), D(100))
    assert decide.pick([strat("a", up), strat("b", down)], {"a": CTX, "b": CTX}) is None


def test_hit_stop_first_and_gaps() -> None:
    assert decide.hit("CE", D(100), D(140), D(120), D(141), D(99)) == (D(100), "STOP")
    assert decide.hit("CE", D(100), D(140), D(120), D(141), D(110)) == (D(140), "TARGET")
    assert decide.hit("CE", D(100), D(140), D(95), D(96), D(94)) == (D(95), "STOP")  # gap
    assert decide.hit("PE", D(140), D(100), D(120), D(121), D(99)) == (D(100), "TARGET")
    assert decide.hit("PE", D(140), D(100), D(120), D(121), D(110)) is None


def test_lots_follow_the_backtest_rule() -> None:
    # Rs 5,000 risk (1% of 5 lakh); a lot risks (100-80)*65 = 1,300 -> 3 lots
    assert decide.lots(D(500000), D(1), D(100), D(80), 65, D(500000)) == (3, "")
    # one lot risking 1.2%: still one lot; 2%: skipped
    assert decide.lots(D(500000), D(1), D(100), D(100) - D(6000) / 65, 65, D(500000))[0] == 1
    assert decide.lots(D(500000), D(1), D(200), D(40), 65, D(500000)) == (
        0,
        "one lot risks more than 1.5%",
    )
    assert decide.lots(D(500000), D(1), D(100), D(80), 65, D(10000)) == (1, "")
    assert decide.lots(D(500000), D(1), D(100), D(80), 65, D(1000)) == (0, "not enough cash")


def test_premiums_follow_the_option() -> None:
    now = datetime(2026, 1, 5, 10, 0, tzinfo=IST)
    p = decide.premiums(
        "CE", D(26000), date(2026, 1, 6), now, D(26000), D(100), D(100), D(25970), D(26060), 0.065
    )
    assert p is not None
    assert p.stop < p.entry < p.target and p.max_entry == D("105.00")
    assert (p.stop * 20) % 1 == 0 and (p.target * 20) % 1 == 0  # 0.05 ticks
    # a put gains when Nifty falls
    q = decide.premiums(
        "PE", D(26000), date(2026, 1, 6), now, D(26000), D(100), D(100), D(26030), D(25940), 0.065
    )
    assert q is not None and q.stop < q.entry < q.target


def test_r_multiple_and_ticks() -> None:
    assert decide.r_multiple(D(100), D(80), D(140)) == D(2)
    assert decide.r_multiple(D(100), D(80), D(80)) == D(-1)
    assert decide.to_tick(D("100.03")) == D("100.05") and decide.to_tick(D("100.01")) == D("100.00")
    assert decide.to_tick(D("100.01"), up=True) == D("100.05")


def test_no_calls_in_the_first_5_minutes_or_after_14_30() -> None:
    assert decide.too_late_or_early(at(9, 20)) is False
    assert decide.too_late_or_early(at(9, 15)) is True
    assert decide.too_late_or_early(at(14, 35)) is True


def five(day: date, n: int, start: float = 26000) -> list[Bar]:
    first = at(9, 15, day)
    return [
        Bar(
            first + i * 300,
            int((start + i) * 100),
            int((start + i + 5) * 100),
            int((start + i - 5) * 100),
            int((start + i + 1) * 100),
            0,
        )
        for i in range(n)
    ]


def test_context_sees_closed_candles_and_two_earlier_sessions() -> None:
    prev2, prev = DAY - timedelta(days=4), DAY - timedelta(days=3)  # Thu 1, Fri 2 Jan
    bars = five(prev2, 75) + five(prev, 75) + five(DAY, 10)
    ctx = decide.context(bars, [], DAY, at(9, 45), None, False, 0)
    assert ctx is not None
    assert len(ctx.today) == 6 and len(ctx.history) == 150
    assert ctx.level("PDH") is not None and ctx.level("ORH") is not None
    assert decide.context(bars, [], DAY, at(9, 15), None, False, 0) is None


def test_messages() -> None:
    t = decide.call_text(
        decide.CallText(
            "NIFTY 06 JAN 26000 CE",
            "CE",
            D(100),
            D(105),
            D(80),
            D("140.5"),
            D(25970),
            D(26060),
            at(10, 10),
            "Closed above ORH",
            "ORB",
            1,
            3,
            195,
            True,
        )
    )
    assert "TEST" in t and "BUY NIFTY 06 JAN 26000 CE" in t and "Lots 3 (195 qty)" in t
    assert "2 strategies agree" in t and "Valid till 10:10" in t and "₹140.5" in t
    assert "+2.00R" in decide.exit_text("X", "TARGET", D(140), D(26060), D("2.00"), False)


def test_counter_trend_signal_never_calls() -> None:
    from dataclasses import replace

    up, down = Signal("CE", D(100), D(140)), Signal("PE", D(140), D(100))
    trend_up = replace(CTX, day_type="TREND_UP")
    assert decide.pick([strat("a", down)], {"a": trend_up}) is None
    p = decide.pick([strat("a", down), strat("b", up)], {"a": trend_up, "b": trend_up})
    assert p is not None and [s.key for s in p.strategies] == ["b"]  # the put does not cancel


def test_scan_every_strategy_marks_counter_trend_and_drops_bad_levels() -> None:
    up, down = Signal("CE", D(100), D(140)), Signal("PE", D(140), D(100))
    wrong = Signal("CE", D(125), D(140))  # stop above the price now
    trend = Context(day=DAY, now=at(10, 0), today=(), history=(), day_type="TREND_UP")
    ss = [strat("a", up), strat("b", down), strat("c", wrong), strat("d", None)]
    hits = decide.scan(ss, {s.key: trend for s in ss}, D(120))
    assert [(h.strategy.key, h.skipped) for h in hits] == [("a", False), ("b", True)]
    assert [(side, skipped, len(g)) for side, skipped, g in decide.groups(hits)] == [
        ("CE", False, 1),
        ("PE", True, 1),
    ]
    assert [h.strategy.key for h in decide.agreeing(hits, "PE")] == []  # against the trend


def test_the_calls_strategies_lead_their_side() -> None:
    up = Signal("CE", D(100), D(140))
    a, b, c = strat("a", up), strat("b", up), strat("c", up)
    hits = [decide.Hit(c, up, False), decide.Hit(b, up, False)]
    picked = decide.Pick((a, b), up)  # a saw the call's context only
    out = decide.with_call(hits, picked)
    assert [h.strategy.key for h in out] == ["a", "b", "c"]
    assert len(decide.agreeing(out, "CE")) == 3
