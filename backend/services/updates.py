"""Monthly update checklist: reference data age, automatic checks and dated reminders."""

from dataclasses import dataclass
from datetime import date, datetime

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from backend.db.models import CandleSeries
from backend.reference.verified import SOURCES, Source
from backend.services import holidays, storage, weights

CHECKLIST_DOC = "docs/UPDATES-CHECKLIST.md"


@dataclass(frozen=True)
class Item:
    source: Source
    days: int  # since last verified

    @property
    def due(self) -> bool:
        return self.days > self.source.max_age_days


@dataclass(frozen=True)
class Check:
    name: str
    ok: bool
    detail: str


def items(today: date) -> list[Item]:
    return [Item(s, (today - s.verified_on).days) for s in SOURCES]


def reminders(today: date) -> list[str]:
    """Things that come round on the calendar, for the month of `today`."""
    m = today.month
    out = []
    if m == 1:
        out.append("Union Budget on 1 Feb: watch for STT, STCG / LTCG or exemption changes.")
    if m == 2:
        out.append("Add any Budget changes (STT, capital gains tax) with their effective dates.")
    if m == 4:
        out.append("New financial year: confirm the Finance Act kept the Budget's tax rates.")
    if m in (3, 9):
        out.append("NSE index rebalancing: refresh index member lists and Nifty 50 weights.")
    if m in (10, 11, 12):
        out.append("NSE publishes next year's holiday list (usually in December).")
    if m == 12:
        out.append("Note next year's special sessions (Muhurat trading) when NSE announces them.")
    out.append(
        "GitHub turns off scheduled jobs after 60 days without a commit: make one if needed."
    )
    return out


def auto_checks(db: Session, today: date) -> list[Check]:
    last_year = holidays.last_covered_year()
    need = today.year + 1 if today.month >= 11 else today.year
    rep = storage.report(db)
    synced: datetime | None = db.scalar(select(func.max(CandleSeries.updated_at)))
    sync_age = None if synced is None else (today - synced.date()).days
    nifty = weights.SNAPSHOTS["NIFTY50"].as_of
    due = [i.source.name for i in items(today) if i.due]
    return [
        Check(
            "Holiday calendar",
            last_year >= need,
            f"covers up to {last_year}" + ("" if last_year >= need else f"; add {need}"),
        ),
        Check(
            "Database size",
            rep.ok,
            f"{rep.db_bytes / storage.MB:.0f} MB used, {rep.free_bytes / storage.MB:.0f} MB free "
            f"(keep {rep.keep_free_bytes / storage.MB:.0f} MB free)",
        ),
        Check(
            "Reference data checked recently",
            not due,
            "all within their limits" if not due else "overdue: " + ", ".join(due),
        ),
        Check(
            "Nifty 50 weights",
            (today - nifty).days <= 200,
            f"as of {nifty.isoformat()}",
        ),
        Check(
            "Daily candle sync",
            sync_age is not None and sync_age <= 5,
            "never ran" if sync_age is None else f"last run {sync_age} day(s) ago",
        ),
    ]


def _day(d: date) -> str:
    return f"{d.day} {d:%b %Y}"


def issue(db: Session, today: date) -> tuple[str, str, int]:
    """(title, markdown body, number of problems) for the monthly GitHub issue."""
    checks = auto_checks(db, today)
    problems = sum(not c.ok for c in checks)
    lines = [f"Monthly check of hand-kept data. Details: `{CHECKLIST_DOC}`.", ""]
    lines += ["## Automatic checks", ""]
    lines += [f"- {'✅' if c.ok else '⚠️'} **{c.name}**: {c.detail}" for c in checks]
    lines += ["", "## Verify against the source", ""]
    for i in items(today):
        s = i.source
        flag = " ⚠️ overdue" if i.due else ""
        lines.append(
            f"- [ ] **{s.name}**: last verified {_day(s.verified_on)} ({i.days} days ago){flag}  \n"
            f"  check: {s.check} · code: `{s.where}`"
        )
    lines += ["", "## This month", ""]
    lines += [f"- [ ] {r}" for r in reminders(today)]
    lines += [
        "",
        "After checking a source, update its date in `backend/reference/verified.py` "
        "(even if nothing changed) and close this issue.",
    ]
    title = f"Update checklist: {today:%b %Y}" + (f" ({problems} to fix)" if problems else "")
    return title, "\n".join(lines), problems
