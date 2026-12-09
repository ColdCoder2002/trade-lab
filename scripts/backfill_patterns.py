"""Fill candlestick-pattern hits for days the nightly scan missed (e.g. no candles that night),
from the stored daily candles cut at each day, then let the Pattern Journal pick up the new
signals. Runs against the database in DATABASE_URL; the daily candles must already hold the days.

Usage:
  DATABASE_URL=... python scripts/backfill_patterns.py 2026-12-07 2026-12-08 [--no-journal]
"""

import argparse
import sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from sqlalchemy.orm import Session  # noqa: E402

from backend.db.session import get_engine  # noqa: E402
from backend.services import board, holidays, pattern_journal, pattern_scan  # noqa: E402

BUDGET_S = 40.0


def backfill_day(db: Session, day: date) -> int:
    """All stocks for one day; returns how many hits the day has now."""
    tokens = board.stock_tokens(db)
    cursor: str | None = None
    while True:
        n, cursor, done, left = pattern_scan.backfill(db, day, tokens, cursor, BUDGET_S)
        print(f"  {day}: {n} stocks scanned, {left} left", flush=True)
        if done:
            return len(pattern_scan.for_day(db, day))


def journal(db: Session) -> None:
    cursor: int | None = None
    while True:
        res = pattern_journal.run(db, cursor, BUDGET_S)
        if cursor is None:
            print(f"journal: {len(res.new_signals)} new signals", flush=True)
        if res.done:
            return
        cursor = res.last_id


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("days", nargs="+", type=date.fromisoformat)
    ap.add_argument("--no-journal", action="store_true", help="only the hits")
    args = ap.parse_args(argv)
    bad = [d for d in args.days if not holidays.is_trading_day(d)]
    if bad:
        print(f"not trading days: {', '.join(map(str, bad))}", file=sys.stderr)
        return 2
    engine = get_engine()
    if engine is None:
        print("DATABASE_URL is not set", file=sys.stderr)
        return 2
    with Session(engine) as db:
        for day in sorted(args.days):
            print(f"{day}: {backfill_day(db, day)} hits", flush=True)
        if not args.no_journal:
            journal(db)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
