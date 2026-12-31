"""A strategy's report card and the pass rule that decides whether it may send live calls.

Rules are built on the train years (2021-2024) and judged on the test years (2025 on), which
are never used for tuning. Pass (owner 2026-12-12): after charges, money made in both periods,
and on the test years an average of at least +0.15R per trade, at least 40 trades, a profit
factor of at least 1.2 and a worst drawdown of at most 12R. Win rate is shown, not a rule.
"""

from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from typing import Any, Literal

from backend.fno.backtest.engine import Trade

TRAIN_END = date(2024, 12, 31)
MIN_AVG_R = Decimal("0.15")
MIN_TRADES = 40
MIN_PF = Decimal("1.2")
MAX_DD_R = Decimal(12)
TWO = Decimal("0.01")
ZERO = Decimal(0)


def _q(v: Decimal) -> Decimal:
    return v.quantize(TWO, ROUND_HALF_UP)


@dataclass(frozen=True)
class Summary:
    trades: int
    wins: int
    win_rate: Decimal  # %
    avg_r: Decimal  # expectancy per trade
    profit_factor: Decimal | None  # None: no losing trade
    pnl: Decimal  # rupees after charges
    charges: Decimal
    max_dd_r: Decimal  # worst fall from a peak of the running R total


def summarize(trades: Iterable[Trade]) -> Summary:
    ts = sorted(trades, key=lambda t: t.entry_ts)
    n = len(ts)
    wins = [t for t in ts if t.pnl > 0]
    won = sum((t.pnl for t in wins), ZERO)
    lost = -sum((t.pnl for t in ts if t.pnl < 0), ZERO)
    run = peak = dd = ZERO
    for t in ts:
        run += t.r
        peak = max(peak, run)
        dd = max(dd, peak - run)
    return Summary(
        trades=n,
        wins=len(wins),
        win_rate=_q(Decimal(len(wins) * 100) / n) if n else ZERO,
        avg_r=_q(sum((t.r for t in ts), ZERO) / n) if n else ZERO,
        profit_factor=_q(won / lost) if lost > 0 else None,
        pnl=_q(won - lost),
        charges=_q(sum((t.charges for t in ts), ZERO)),
        max_dd_r=_q(dd),
    )


@dataclass(frozen=True)
class Check:
    label: str
    ok: bool
    value: str  # what the strategy did
    need: str  # what the rule asks


TRAIN_CHECK = "Profit in 2021-24"


def checks(train: Summary, test: Summary) -> list[Check]:
    """The pass rule, one line per condition (the report card shows them as ticks)."""
    pf = test.profit_factor
    return [
        Check(TRAIN_CHECK, train.pnl > 0, f"Rs {train.pnl}", "> 0"),
        Check("Profit in 2025 on", test.pnl > 0, f"Rs {test.pnl}", "> 0"),
        Check("Test trades", test.trades >= MIN_TRADES, str(test.trades), f">= {MIN_TRADES}"),
        Check("Test average", test.avg_r >= MIN_AVG_R, f"{test.avg_r}R", f">= {MIN_AVG_R}R"),
        Check(
            "Test profit factor",
            pf is None or pf >= MIN_PF,
            "no loss" if pf is None else str(pf),
            f">= {MIN_PF}",
        ),
        Check(
            "Test worst drawdown", test.max_dd_r <= MAX_DD_R, f"{test.max_dd_r}R", f"<= {MAX_DD_R}R"
        ),
    ]


TREND_GROUPS = ("with", "against", "range", "forming")


def trend_group(t: Trade) -> str:
    """With the day's trend (CE on a trend-up day, PE on a trend-down day), against it, on a
    range day, or before the day type is known (until 09:30). A breakout that came before the
    day type could turn, on a day with a trend sign, counts with the trend."""
    if t.early_trend:
        return "with"
    if t.day_type == "RANGE":
        return "range"
    if t.day_type in ("TREND_UP", "TREND_DOWN"):
        up = t.day_type == "TREND_UP"
        return "with" if (t.side == "CE") == up else "against"
    return "forming"


def _judge(train: Summary, test: Summary) -> tuple[str, ...]:
    """Why the pass rule fails (empty = passed)."""
    why: list[str] = []
    if train.pnl <= 0:
        why.append("Lost money in the train years")
    if test.pnl <= 0:
        why.append("Lost money in the test years")
    if test.trades < MIN_TRADES:
        why.append(f"Only {test.trades} test trades (need {MIN_TRADES})")
    if test.avg_r < MIN_AVG_R:
        why.append(f"Test average {test.avg_r}R (need {MIN_AVG_R}R)")
    if test.profit_factor is not None and test.profit_factor < MIN_PF:
        why.append(f"Test profit factor {test.profit_factor} (need {MIN_PF})")
    if test.max_dd_r > MAX_DD_R:
        why.append(f"Test drawdown {test.max_dd_r}R (max {MAX_DD_R}R)")
    return tuple(why)


@dataclass(frozen=True)
class Part:
    """The trades of one day-type group, judged by the same pass rule."""

    train: Summary
    test: Summary
    passed: bool
    reasons: tuple[str, ...]


def _part(ts: list[Trade]) -> Part:
    train = summarize(t for t in ts if t.day <= TRAIN_END)
    test = summarize(t for t in ts if t.day > TRAIN_END)
    why = _judge(train, test)
    return Part(train, test, not why, why)


@dataclass(frozen=True)
class Card:
    train: Summary
    test: Summary
    passed: bool
    reasons: tuple[str, ...]  # why it failed (empty when it passed)
    by_trend: dict[str, Part] = field(default_factory=dict)  # with / against / range / forming


def card(trades: Iterable[Trade]) -> Card:
    ts = list(trades)
    whole = _part(ts)
    groups = {g: _part([t for t in ts if trend_group(t) == g]) for g in TREND_GROUPS}
    return Card(whole.train, whole.test, whole.passed, whole.reasons, groups)


def summary_of(d: Mapping[str, Any]) -> Summary:
    """A Summary back from a stored card (its numbers are strings)."""
    pf = d.get("profit_factor")
    return Summary(
        trades=int(d["trades"]),
        wins=int(d["wins"]),
        win_rate=Decimal(str(d["win_rate"])),
        avg_r=Decimal(str(d["avg_r"])),
        profit_factor=None if pf in (None, "None") else Decimal(str(pf)),
        pnl=Decimal(str(d["pnl"])),
        charges=Decimal(str(d["charges"])),
        max_dd_r=Decimal(str(d["max_dd_r"])),
    )


@dataclass(frozen=True)
class DayTypeMoney:
    """A year's trades on one type of day, in rupees after charges."""

    trades: int
    wins: int
    pnl: Decimal


@dataclass(frozen=True)
class YearMoney:
    """One test year in rupees after charges, for the Strategies page. The years are never added
    up: the trades grew or shrank with the test size (2 lots from 2027)."""

    trades: int
    wins: int
    pnl: Decimal
    avg_win: Decimal
    avg_loss: Decimal  # negative
    avg_used: Decimal  # premium paid per trade
    worst_fall: Decimal  # deepest fall from a peak of the year's running total
    by_trend: dict[str, DayTypeMoney]  # with / against / range / forming, those with a trade


def _day_types(ts: list[Trade]) -> dict[str, DayTypeMoney]:
    out: dict[str, DayTypeMoney] = {}
    for g in TREND_GROUPS:
        pnl = [t.pnl for t in ts if trend_group(t) == g]
        if pnl:
            out[g] = DayTypeMoney(len(pnl), sum(1 for p in pnl if p > 0), _q(sum(pnl, ZERO)))
    return out


def _year_money(ts: list[Trade]) -> YearMoney:
    wins = [t.pnl for t in ts if t.pnl > 0]
    losses = [t.pnl for t in ts if t.pnl <= 0]
    run = peak = fall = ZERO
    for t in ts:
        run += t.pnl
        peak = max(peak, run)
        fall = max(fall, peak - run)

    def avg(xs: list[Decimal]) -> Decimal:
        return _q(sum(xs, ZERO) / len(xs)) if xs else ZERO

    return YearMoney(
        trades=len(ts),
        wins=len(wins),
        pnl=_q(run),
        avg_win=avg(wins),
        avg_loss=avg(losses),
        avg_used=avg([t.entry * t.qty for t in ts]),
        worst_fall=_q(fall),
        by_trend=_day_types(ts),
    )


def years(trades: Iterable[Trade]) -> dict[str, YearMoney]:
    """Each test year with a trade: "2025", "2026", ..."""
    by: dict[str, list[Trade]] = {}
    for t in sorted((t for t in trades if t.day > TRAIN_END), key=lambda t: t.entry_ts):
        by.setdefault(str(t.day.year), []).append(t)
    return {y: _year_money(ts) for y, ts in by.items()}


Tier = Literal["live", "pass", "near", "few", "fail", "untested"]
NEAR_MISSES = 2


def tier(c: Mapping[str, Any] | None, alerts: bool) -> Tier:
    """How far a strategy can be trusted, for the leaderboard and the watch signals: live =
    switched on for Telegram; pass = passed; few = under 40 test trades (luck); near = made
    money in the test years and misses at most 2 rules; fail = the rest; untested = no
    current backtest."""
    if alerts:
        return "live"
    if c is None:
        return "untested"
    if c.get("passed"):
        return "pass"
    train, test = summary_of(c["train"]), summary_of(c["test"])
    if test.trades < MIN_TRADES:
        return "few"
    misses = sum(1 for k in checks(train, test) if not k.ok)
    return "near" if test.pnl > 0 and misses <= NEAR_MISSES else "fail"
