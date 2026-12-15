"""The Step 7 strategies on hand-made 5-minute candles: each fires on its own setup with the
stop it promises, and stays quiet when the setup is missing."""

from dataclasses import replace
from decimal import Decimal

from backend.fno.strategies import breakouts as b
from backend.fno.strategies import patterns as p
from backend.fno.strategies import reversal as r
from backend.fno.strategies import trend as t
from tests.fno.backtest.test_first5 import c, ctx, flat

D = Decimal


def test_orb30() -> None:
    today = [*flat(6), c(6, 26004, 26022, 26003, 26020)]
    sig = b.orb30(ctx(today, {}))
    assert sig is not None and sig.side == "CE" and sig.stop == D(26000)
    assert sig.target == D(26060)
    assert b.orb30(ctx([*today, c(7, 26020, 26030, 26015, 26025)], {})) is None


def test_inside_bar() -> None:
    mother, inside = c(4, 26000, 26030, 25980, 26010), c(5, 26010, 26020, 25990, 26005)
    today = [*flat(4), mother, inside, c(6, 26010, 26040, 26008, 26035)]
    sig = b.inside_bar(ctx(today, {}))
    assert sig is not None and sig.side == "CE" and sig.stop == D(25985)
    not_inside = [*flat(4), mother, c(5, 26010, 26035, 25990, 26005), today[-1]]
    assert b.inside_bar(ctx(not_inside, {})) is None


def test_nr7() -> None:
    today = [*flat(7), c(7, 26000, 26004, 25998, 26002), c(8, 26002, 26020, 26001, 26015)]
    sig = b.nr7(ctx(today, {}))
    assert sig is not None and sig.side == "CE" and sig.stop == D(25993)
    wide = [*flat(7), c(7, 26000, 26010, 25990, 26002), today[-1]]
    assert b.nr7(ctx(wide, {})) is None


def test_cpr_breakout_needs_a_narrow_cpr() -> None:
    today = [*flat(6, 25990), c(6, 25995, 26025, 25994, 26020)]
    narrow = {"P": (D(26000),), "TC": (D(26010),), "BC": (D(25990),)}
    sig = b.cpr_breakout(ctx(today, narrow))
    assert sig is not None and sig.side == "CE" and sig.stop == D(25985)
    wide = {"P": (D(26000),), "TC": (D(26100),), "BC": (D(25900),)}
    assert b.cpr_breakout(ctx(today, wide)) is None


def test_pivot_break() -> None:
    today = [*flat(6, 26030), c(6, 26035, 26065, 26034, 26060)]
    sig = b.pivot_break(ctx(today, {"R1": (D(26050),)}))
    assert sig is not None and sig.side == "CE" and sig.stop == D(26029)
    again = [*today, c(7, 26060, 26070, 26055, 26065)]
    assert b.pivot_break(ctx(again, {"R1": (D(26050),)})) is None  # not the first close above


def test_gap_go_and_gap_fill() -> None:
    gap_up = {"PDC": (D(25900),)}  # opens 26000: +0.39%
    go = [*flat(3), c(3, 26004, 26025, 26003, 26020)]
    sig = b.gap_go(ctx(go, gap_up))
    assert sig is not None and sig.side == "CE" and sig.stop == D(25990)
    assert b.gap_go(ctx(go, {"PDC": (D(25990),)})) is None  # gap too small
    assert b.gap_fill(ctx(go, gap_up)) is None
    fail = [*flat(3), c(3, 25996, 25997, 25975, 25980)]
    sig = b.gap_fill(ctx(fail, gap_up))
    assert sig is not None and sig.side == "PE" and sig.stop == D(26010)


def test_vwap_reclaim() -> None:
    today = [*flat(6, 25990), c(6, 25992, 26015, 25991, 26012)]
    sig = t.vwap_reclaim(ctx(today, {"VWAP": (D(26000),)}))
    assert sig is not None and sig.side == "CE" and sig.stop == D(25986)
    assert t.vwap_reclaim(ctx(today, {})) is None


def test_hh_breakout() -> None:
    lv = {"SWING_H": (D(25980), D(26000)), "SWING_L": (D(25950), D(25970))}
    today = [*flat(6, 25990), c(6, 25992, 26012, 25991, 26010)]
    sig = t.hh_breakout(ctx(today, lv))
    assert sig is not None and sig.side == "CE" and sig.stop == D(25965)
    mixed = {"SWING_H": (D(26020), D(26000)), "SWING_L": (D(25950), D(25970))}
    assert t.hh_breakout(ctx(today, mixed)) is None


def test_engulfing_at_a_level() -> None:
    today = [*flat(6), c(6, 26010, 26012, 26001, 26003), c(7, 26002, 26030, 25998, 26025)]
    sig = r.engulfing(ctx(today, {"S1": (D(26000),)}))
    assert sig is not None and sig.side == "CE" and sig.stop == D(25993) and "S1" in sig.reason
    assert r.engulfing(ctx(today, {"S1": (D(25900),)})) is None  # no level nearby


def test_morning_star() -> None:
    star = [c(6, 26050, 26052, 26000, 26002), c(7, 26002, 26006, 25996, 26000)]
    today = [*flat(6), *star, c(8, 26000, 26035, 25999, 26030)]
    sig = r.three_candle(ctx(today, {}))
    assert sig is not None and sig.side == "CE" and sig.stop == D(25991)
    weak = [*flat(6), *star, c(8, 26000, 26022, 25999, 26020)]  # under the red body's middle
    assert r.three_candle(ctx(weak, {})) is None


def test_failed_orb() -> None:
    lv = {"ORH": (D(26010),), "ORL": (D(25990),)}
    broke = [*flat(3), c(3, 26005, 26025, 26004, 26020), c(4, 26018, 26020, 26008, 26010)]
    today = [*broke, c(5, 26008, 26009, 25985, 25990)]
    sig = r.failed_orb(ctx(today, lv))
    assert sig is not None and sig.side == "PE" and sig.stop == D(26030)
    never = [*flat(5), c(5, 26008, 26009, 25985, 25990)]
    assert r.failed_orb(ctx(never, lv)) is None


def test_fvg_fill() -> None:
    gap = [
        c(3, 26000, 26005, 25996, 26004),
        c(4, 26004, 26040, 26003, 26038),
        c(5, 26038, 26050, 26015, 26045),  # gap 26005-26015
        c(6, 26045, 26055, 26020, 26050),
    ]
    today = [*flat(3), *gap, c(7, 26020, 26035, 26010, 26030)]
    sig = r.fvg_fill(ctx(today, {}))
    assert sig is not None and sig.side == "CE" and sig.stop == D(26000)
    no_touch = [*flat(3), *gap, c(7, 26030, 26045, 26018, 26040)]
    assert r.fvg_fill(ctx(no_touch, {})) is None


def test_double_bottom() -> None:
    rows = [
        (26060, 26062, 26048, 26050),
        (26050, 26052, 26030, 26032),
        (26032, 26034, 26012, 26015),
        (26015, 26018, 26000, 26010),  # first bottom
        (26010, 26030, 26008, 26028),
        (26028, 26045, 26025, 26040),
        (26040, 26050, 26035, 26045),  # neckline 26050
        (26045, 26046, 26025, 26028),
        (26028, 26030, 26010, 26012),
        (26012, 26015, 26002, 26008),  # second bottom
        (26008, 26025, 26006, 26022),
        (26022, 26040, 26020, 26038),
    ]
    base = [c(i, *x) for i, x in enumerate(rows)]
    sig = p.double_bottom(ctx([*base, c(12, 26038, 26058, 26036, 26054)], {}))
    assert sig is not None and sig.side == "CE" and sig.stop == D(25995)
    assert p.double_bottom(ctx([*base, c(12, 26038, 26050, 26036, 26045)], {})) is None


def test_flag() -> None:
    pole = [
        c(6, 26000, 26012, 25998, 26010),
        c(7, 26010, 26022, 26008, 26020),
        c(8, 26020, 26032, 26018, 26030),
        c(9, 26030, 26045, 26028, 26042),
    ]
    rest = [
        c(10, 26042, 26044, 26030, 26034),
        c(11, 26034, 26040, 26028, 26032),
        c(12, 26032, 26038, 26027, 26030),
    ]
    today = [*flat(6), *pole, *rest, c(13, 26030, 26052, 26029, 26050)]
    sig = p.flag(ctx(today, {}))
    assert sig is not None and sig.side == "CE" and sig.stop == D(26022)
    deep = [*flat(6), *pole, *rest[:-1], c(12, 26032, 26038, 26010, 26030), today[-1]]
    assert p.flag(ctx(deep, {})) is None  # gave back more than half the pole


def test_afternoon_break() -> None:
    today = [*flat(45), c(45, 26000, 26004, 25996, 26001), c(46, 26002, 26025, 26001, 26020)]
    sig = p.afternoon_break(ctx(today, {}))
    assert sig is not None and sig.side == "CE" and sig.stop == D(26000)
    assert p.afternoon_break(ctx(today[:30], {})) is None  # before 13:00


def test_expiry_orb_on_expiry_only() -> None:
    today = [
        c(0, 26000, 26010, 25990, 26005),
        c(1, 26005, 26008, 25995, 26000),
        c(2, 26000, 26025, 25999, 26020),
    ]
    x = ctx(today, {})
    assert p.expiry_orb(x) is None
    sig = p.expiry_orb(replace(x, expiry_day=True))
    assert sig is not None and sig.side == "CE" and sig.stop == D(26000)


def test_fifteen_minute_candles() -> None:
    five = [*flat(6), c(6, 26000, 26050, 25990, 26040)]
    big = t.fifteen(tuple(five))
    assert len(big) == 2  # the 09:45 candle is not complete yet
    assert big[0].open == D(26000) and big[0].high == D(26005)


def test_heikin_ashi() -> None:
    ha = t.heikin_ashi((c(0, 100, 110, 90, 104), c(1, 104, 120, 100, 118)))
    o0, _, _, c0 = ha[0]
    assert (o0, c0) == (102.0, 101.0)
    assert ha[1][0] == (o0 + c0) / 2
