from datetime import date, datetime
from decimal import Decimal

from backend.fno.levels import levels as lv
from backend.services.series import Bar

D1 = date(2026, 1, 5)
D2 = date(2026, 1, 6)


def bar(day: date, hh: int, mm: int, h: float, low: float, c: float, v: int = 0) -> Bar:
    ts = int(datetime(day.year, day.month, day.day, hh, mm, tzinfo=lv.IST).timestamp())
    return Bar(ts, int(c * 100), int(h * 100), int(low * 100), int(c * 100), v)


def session(day: date, closes: list[float], start: tuple[int, int] = (9, 15)) -> list[Bar]:
    out = []
    hh, mm = start
    for c in closes:
        out.append(bar(day, hh, mm, c + 5, c - 5, c))
        mm += 5
        if mm == 60:
            hh, mm = hh + 1, 0
    return out


def test_cpr_textbook() -> None:
    # H 26100, L 25900, C 26050: P 26016.67, BC 26000, TC 26033.33
    c = lv.cpr(lv.Hlc(2610000, 2590000, 2605000))
    assert (c.pivot, c.bc, c.tc) == (Decimal("26016.67"), Decimal("26000.00"), Decimal("26033.33"))
    assert c.r1 == Decimal("26133.33") and c.s1 == Decimal("25933.33")
    assert c.r2 == Decimal("26216.67") and c.s2 == Decimal("25816.67")
    assert c.width_pct == Decimal("0.128") and c.narrow


def test_cpr_top_is_never_below_bottom() -> None:
    c = lv.cpr(lv.Hlc(2610000, 2590000, 2591000))  # close near the low flips TC / BC
    assert c.tc >= c.bc


def test_opening_range_only_after_0925_candle() -> None:
    day = session(D2, [26000, 26020])
    assert lv.opening_range(day) is None
    day = session(D2, [26000, 26020, 25990, 26100])
    assert lv.opening_range(day) == (2602500, 2598500)


def test_vwap_weights_index_by_future_volume() -> None:
    idx = [bar(D2, 9, 15, 110, 90, 100), bar(D2, 9, 20, 130, 110, 120), bar(D2, 9, 25, 10, 5, 7)]
    fut = [bar(D2, 9, 15, 0, 0, 0, v=1), bar(D2, 9, 20, 0, 0, 0, v=3)]
    # (100*1 + 120*3) / 4 = 115; the third candle has no future volume
    assert lv.vwap(idx, fut) == Decimal("115.00")
    assert lv.vwap(idx, []) is None


def test_swings_need_both_sides() -> None:
    bars = session(D1, [100, 101, 105, 102, 101, 103, 98, 104, 106])
    highs, lows = lv.swings(bars)
    assert highs == [11000]  # 105 + 5; the last candles are not confirmed yet
    assert lows == [9300]  # 98 - 5


def test_round_numbers_near_price() -> None:
    assert lv.round_numbers(2603000) == [
        Decimal(x) for x in (25800, 25900, 26000, 26100, 26200, 26300)
    ]


def test_compute_whole_session() -> None:
    prev = session(D1, [25900, 26000, 26050])
    today = session(D2, [26060, 26070, 26080, 26150, 26160])
    fut = [Bar(b.ts, 0, 0, 0, 0, 10) for b in today]
    out = lv.compute(prev + today, fut, D2)
    kinds = {lvl.kind: lvl.price for lvl in out.levels}
    assert kinds["PDH"] == Decimal("26055.00") and kinds["PDL"] == Decimal("25895.00")
    assert kinds["PDC"] == Decimal("26050.00")
    assert kinds["ORH"] == Decimal("26085.00") and kinds["ORL"] == Decimal("26055.00")
    assert "VWAP" in kinds and "P" in kinds and "ROUND" in kinds
    assert out.cpr is not None
    assert out.day.kind in ("TREND_UP", "RANGE")


def test_compute_before_open_has_previous_day_only() -> None:
    prev = session(D1, [25900, 26000, 26050])
    out = lv.compute(prev, [], D2)
    kinds = {lvl.kind for lvl in out.levels}
    assert {"PDH", "PDL", "PDC", "P"} <= kinds
    assert not kinds & {"ORH", "ORL", "VWAP"}
    assert out.day.kind == "FORMING"


def test_compute_without_history() -> None:
    out = lv.compute([], [], D2)
    assert out.levels == [] and out.cpr is None and out.day.kind == "FORMING"
