"""One week (Mon-Fri) of the Pattern Journal for one approach: what came in, what was bought and
closed, booked and running P&L, the P&L of each day, and all 4 approaches side by side. Used by
the Sunday Telegram report and the Journal's "This week" card."""

from dataclasses import dataclass, field
from datetime import date, timedelta

from sqlalchemy.orm import Session

from backend.analytics.patterns.rules import APPROACHES
from backend.services import pattern_journal_view as view

CLOSED = ("target", "stop", "trail", "time")
NOT_BOUGHT = ("not_bought", "skipped")


def week_of(d: date) -> tuple[date, date]:
    """Monday and Friday of the week holding d."""
    monday = d - timedelta(days=d.weekday())
    return monday, monday + timedelta(days=4)


def last_full_week(today: date) -> tuple[date, date]:
    """The latest Mon-Fri week that has ended by `today` (on Sat / Sun: this week)."""
    monday, friday = week_of(today)
    return (monday, friday) if today.weekday() >= 5 else week_of(monday - timedelta(days=7))


@dataclass(frozen=True)
class Closed:
    symbol: str
    pattern: str
    status: str
    net_rs: float
    net_pct: float
    days: int


@dataclass(frozen=True)
class Running:
    symbol: str
    net_rs: float  # at the week's last close, before charges


@dataclass
class Week:
    code: str
    start: date
    end: date
    new: int = 0
    bought: int = 0
    not_bought: int = 0
    closed: list[Closed] = field(default_factory=list)
    running: list[Running] = field(default_factory=list)
    days: list[tuple[date, float]] = field(default_factory=list)  # ₹ before charges
    ways: dict[str, float | None] = field(default_factory=dict)  # code -> % per closed trade

    @property
    def booked(self) -> float:
        return round(sum(c.net_rs for c in self.closed), 2)

    @property
    def open_rs(self) -> float:
        return round(sum(r.net_rs for r in self.running), 2)

    @property
    def won(self) -> int:
        return sum(1 for c in self.closed if c.net_pct > 0)

    @property
    def per_trade(self) -> float | None:
        return (
            round(sum(c.net_pct for c in self.closed) / len(self.closed), 2)
            if self.closed
            else None
        )


def _in(d: date | None, start: date, end: date) -> bool:
    return d is not None and start <= d <= end


def build(db: Session, views: list[view.SignalView], code: str, start: date, end: date) -> Week:
    w = Week(code=code, start=start, end=end)
    per_day: dict[date, float] = {start + timedelta(days=k): 0.0 for k in range(5)}
    for v in views:
        s = v.signal
        if _in(s.formed, start, end):
            w.new += 1
        t = v.trades.get(code)
        if t is None:
            continue
        r = t.row
        if _in(r.entry_day, start, end):
            w.bought += 1
        if r.status in NOT_BOUGHT and _in(
            v.buy_until if r.skip == "untriggered" else s.formed, start, end
        ):
            w.not_bought += 1
        if r.status in CLOSED and _in(r.exit_day, start, end) and t.net_bp is not None:
            w.closed.append(
                Closed(
                    s.symbol,
                    s.pattern,
                    r.status,
                    (t.net_paise or 0) / 100,
                    t.net_bp / 100,
                    r.days or 0,
                )
            )
        held = r.entry_day is not None and r.entry_day <= end and (r.exit_day or end) >= start
        if not held or r.status in NOT_BOUGHT:
            continue
        rows = view.days(db, s, code)
        for d in rows:
            if d.day in per_day:
                per_day[d.day] += d.day_pnl / 100
        open_at_end = r.status == "running" or (r.exit_day is not None and r.exit_day > end)
        upto = [d for d in rows if d.day <= end]
        if open_at_end and upto:
            w.running.append(Running(s.symbol, upto[-1].total_pnl / 100))
    w.days = [(d, round(v, 2)) for d, v in per_day.items()]
    for c in APPROACHES:
        nets = [
            t.net_bp / 100
            for v in views
            if (t := v.trades.get(c)) is not None
            and t.row.status in CLOSED
            and _in(t.row.exit_day, start, end)
            and t.net_bp is not None
        ]
        w.ways[c] = round(sum(nets) / len(nets), 2) if nets else None
    w.closed.sort(key=lambda c: -c.net_pct)
    return w
