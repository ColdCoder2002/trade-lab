from datetime import date
from decimal import Decimal

from backend.paper.analysis import (
    Flow,
    Point,
    absolute_pct,
    harvest,
    intraday,
    mirror,
    replay,
    xirr,
)

D = Decimal


def buy(day: date, token: str, qty: int, price: str, charges: str = "0") -> Flow:
    return Flow(day, token, "buy", qty, D(price), D(charges))


def sell(day: date, token: str, qty: int, price: str, charges: str = "0") -> Flow:
    return Flow(day, token, "sell", qty, D(price), D(charges))


def test_replay_values_holdings_each_day_with_fifo_sells() -> None:
    d1, d2 = date(2026, 11, 2), date(2026, 11, 3)
    px = {("A", d1): D(105), ("A", d2): D(110)}
    r = replay(
        [buy(d1, "A", 10, "100"), sell(d2, "A", 4, "120")], [d1, d2], lambda t, d: px.get((t, d))
    )
    assert r.points == [Point(d1, D("1000.00"), D("1050.00")), Point(d2, D("600.00"), D("660.00"))]
    assert [(x.gain, x.long) for x in r.realized] == [(D(80), False)]
    assert [lot.qty for lot in r.lots["A"]] == [6]


def test_xirr_and_simple_return() -> None:
    flows = [(date(2025, 1, 1), D(-1000)), (date(2026, 1, 1), D(1100))]
    assert xirr(flows) == D("10.0")
    assert absolute_pct(flows) == D("10.00")
    assert xirr([(date(2025, 1, 1), D(-1000))]) is None


def test_mirror_puts_the_same_money_into_the_benchmark() -> None:
    d1, d2, d3 = date(2026, 1, 5), date(2026, 2, 5), date(2026, 3, 5)
    nifty = {d1: D(200), d2: D(250), d3: D(220)}
    out = mirror([buy(d1, "A", 10, "100"), sell(d2, "A", 5, "100")], nifty.get, d3)
    # 1000 buys 5 units; selling 500 sells 2 units at 250; 3 units are worth 660 at the end.
    assert out == [(d1, D(-1000)), (d2, D(500)), (d3, D(660))]


def test_harvest_offsets_short_gains_first_and_estimates_the_saving() -> None:
    today = date(2026, 11, 27)
    flows = [
        buy(date(2025, 6, 2), "A", 10, "200"),  # held over 12 months, now 150: long-term loss 500
        buy(date(2026, 10, 1), "B", 20, "100"),
        sell(date(2026, 10, 15), "B", 10, "200"),  # short-term gain 1000 this year
        buy(date(2026, 11, 2), "C", 10, "100"),  # now 80: short-term loss 200
    ]
    px = {"A": D(150), "B": D(100), "C": D(80)}
    r = replay(flows, sorted({f.day for f in flows}), lambda t, d: px[t])
    plan = harvest(r, lambda t, d: px[t], today)
    assert (plan.fy, plan.stcg, plan.ltcg) == (2026, D("1000.00"), D("0.00"))
    assert [(h.token, h.short_loss, h.long_loss) for h in plan.rows] == [
        ("A", D("0.00"), D("500.00")),
        ("C", D("200.00"), D("0.00")),
    ]
    # 200 of short-term gain offset at 20% plus 4% cess; no long-term gain to offset.
    assert plan.saving == D("41.60")


def test_harvest_long_losses_only_save_tax_above_the_exemption() -> None:
    today = date(2026, 11, 27)
    flows = [
        buy(date(2024, 1, 1), "L", 1000, "100"),
        sell(date(2026, 5, 4), "L", 1000, "300"),  # long-term gain 2,00,000 (1,25,000 exempt)
        buy(date(2025, 1, 1), "A", 10, "200"),  # long-term loss 500
    ]
    px = {"L": D(300), "A": D(150)}
    r = replay(flows, sorted({f.day for f in flows}), lambda t, d: px[t])
    plan = harvest(r, lambda t, d: px[t], today)
    assert plan.ltcg == D("200000.00")
    assert plan.saving == D("65.00")  # 500 x 12.5% x 1.04


def test_intraday_values_holdings_through_the_session() -> None:
    d1, d2 = date(2026, 11, 25), date(2026, 11, 26)
    flows = [buy(d1, "A", 10, "100"), buy(d1, "B", 5, "200"), buy(d2, "A", 10, "110")]
    daily = {("A", d1): D(105), ("B", d1): D(190), ("A", d2): D(112), ("B", d2): D(195)}
    r = replay(flows, [d1, d2], lambda t, d: daily.get((t, d)))
    assert r.held == {d1: {"A": 10, "B": 5}, d2: {"A": 20, "B": 5}}
    minutes = {("A", d2): [(100, D(111)), (200, D(113))]}  # B has no 15m candles that day
    ticks = intraday(
        r,
        [d1, d2],
        lambda t, d: minutes.get((t, d), []),
        lambda t, d: daily.get((t, d)) if d in (d1, d2) else None,
    )
    # Day 1 has no candles at all; day 2: 20 A at 111 then 113, 5 B at yesterday's 190.
    assert [(t.ts, t.invested, t.value) for t in ticks] == [
        (100, D("3100.00"), D("3170.00")),
        (200, D("3100.00"), D("3210.00")),
    ]
