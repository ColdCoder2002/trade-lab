"""Free-tier usage: our own count of API calls and CPU (Vercel Hobby has no usage API) and
the nightly Telegram report of every service against its monthly limit."""

import math
import threading
import time
from dataclasses import dataclass
from datetime import date, timedelta

from sqlalchemy import Engine, func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from backend.db.models import ApiUsage

FLUSH_EVERY_S = 60.0
WARN_AT = 70  # percent
WATCH_AT = 50

# free-plan limits per month (Vercel Hobby, Supabase Free, GitHub Free private repo)
VERCEL_CALLS = 1_000_000
VERCEL_CPU_H = 4.0
SUPABASE_DB_MB = 500
GITHUB_MINUTES = 2000
CLOUDFLARE_DAY = 100_000  # Workers requests per day
BACKUP_MAX_DAYS = 8


class Meter:
    """Counts in memory and writes at most once a minute, so counting adds no real DB load."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.calls = 0
        self.cpu_ms = 0
        self.wall_ms = 0
        self._last = time.monotonic()

    def record(self, cpu_ms: int, wall_ms: int) -> None:
        with self._lock:
            self.calls += 1
            self.cpu_ms += cpu_ms
            self.wall_ms += wall_ms

    def due(self) -> bool:
        return self.calls > 0 and time.monotonic() - self._last >= FLUSH_EVERY_S

    def take(self) -> tuple[int, int, int]:
        with self._lock:
            out = (self.calls, self.cpu_ms, self.wall_ms)
            self.calls = self.cpu_ms = self.wall_ms = 0
            self._last = time.monotonic()
            return out


def add(engine: Engine, day: date, calls: int, cpu_ms: int, wall_ms: int) -> None:
    insert = pg_insert if engine.dialect.name == "postgresql" else sqlite_insert
    stmt = insert(ApiUsage).values(day=day, calls=calls, cpu_ms=cpu_ms, wall_ms=wall_ms)
    stmt = stmt.on_conflict_do_update(
        index_elements=["day"],
        set_={
            "calls": ApiUsage.calls + calls,
            "cpu_ms": ApiUsage.cpu_ms + cpu_ms,
            "wall_ms": ApiUsage.wall_ms + wall_ms,
        },
    )
    with engine.begin() as conn:
        conn.execute(stmt)


def last_30_days(db: Session, today: date) -> tuple[int, int]:
    """(calls, cpu_ms) over the last 30 days: Vercel Hobby has no billing month, its
    limits apply to a rolling 30-day window."""
    row = db.execute(
        select(
            func.coalesce(func.sum(ApiUsage.calls), 0), func.coalesce(func.sum(ApiUsage.cpu_ms), 0)
        ).where(ApiUsage.day > today - timedelta(days=30))
    ).one()
    return int(row[0]), int(row[1])


@dataclass(frozen=True)
class Line:
    name: str
    used: float | None  # None: not measured
    limit: float
    unit: str
    note: str = ""

    @property
    def pct(self) -> int | None:
        if self.used is None or self.limit <= 0:
            return None
        return math.floor(self.used * 100 / self.limit)


def _num(v: float) -> str:
    return f"{v:,.1f}" if v < 100 and v != int(v) else f"{round(v):,}"


def _mark(pct: int | None) -> str:
    if pct is None:
        return "⚪"
    if pct >= WARN_AT:
        return "🔴"
    return "🟡" if pct >= WATCH_AT else "🟢"


def report_text(lines: list[Line], when: str) -> str:
    def order(line: Line) -> int:
        return -(line.pct if line.pct is not None else -1)

    out = [f"<b>📊 Free-tier usage</b> · {when}"]
    for ln in sorted(lines, key=order):
        if ln.used is None:
            body = f"not measured{' · ' + ln.note if ln.note else ''}"
        else:
            body = f"{_num(ln.used)} / {_num(ln.limit)} {ln.unit} · {ln.pct}%"
            if ln.note:
                body += f" · {ln.note}"
        out.append(f"{_mark(ln.pct)} <b>{ln.name}</b>: {body}")
    if any(ln.pct is not None and ln.pct >= WARN_AT for ln in lines):
        out.append(f"\n⚠️ Something is above {WARN_AT}%. Check it before it stops the site.")
    return "\n".join(out)
