"""Backtest the F&O strategies over every stored day and save the report cards.

Runs in the GitHub job (never on Vercel) against DATABASE_URL. Each day's simulator packet is
built from the stored series once and kept in --cache (the job keeps that folder between
runs), so later runs read the database only for days added since.

--append (nightly, after the packets job) plays only the days newer than each stored result, from
fno_sim_days, and adds them; a strategy whose rule changed is left for a full run.

Usage:
  DATABASE_URL=... python scripts/fno_backtest.py [--only orb] [--from 2021-01-01]
      [--to 2026-12-12] [--cache .cache/fno-days]
  DATABASE_URL=... python scripts/fno_backtest.py --append
"""

import argparse
import json
import sys
import time
import zlib
from collections import Counter
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from sqlalchemy import select  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from backend.db.models import FnoSeries  # noqa: E402
from backend.db.session import get_engine  # noqa: E402
from backend.fno import config  # noqa: E402
from backend.fno.backtest import store  # noqa: E402
from backend.fno.backtest.engine import Trade, run_day  # noqa: E402
from backend.fno.backtest.report import card  # noqa: E402
from backend.fno.backtest.strategy import Strategy  # noqa: E402
from backend.fno.sim import day as sim_day  # noqa: E402
from backend.fno.sim.day import SimDay, SimDayMissingError  # noqa: E402
from backend.fno.strategies import ALL, BY_KEY  # noqa: E402
from backend.paper import clock  # noqa: E402


def packet(db: Session, d: date, cache: Path) -> SimDay | None:
    f = cache / f"{d.isoformat()}-v{sim_day.VERSION}.z"
    if f.exists():
        return SimDay(json.loads(zlib.decompress(f.read_bytes())))
    try:
        payload = sim_day.build(db, d)
    except SimDayMissingError as exc:
        print(f"  {d}: skipped ({exc})", flush=True)
        return None
    f.write_bytes(sim_day.pack(payload))
    return SimDay(payload)


def append_new(db: Session, strategies: list[Strategy], today: date) -> int:
    """Play the packed days newer than each stored result; returns the trades added."""
    rows = store.card_rows(db)
    new_pairs = [
        s
        for s in strategies
        if s.pair and (s.key not in rows or rows[s.key].version != store.version(s))
    ]
    if new_pairs:  # they need only the days with recorded option prices: played here in full
        real = sim_day.real_from(db)
        days = [d for d in sim_day.packed_days(db, today) if real is not None and d >= real]
        for s in new_pairs if days else []:
            played = [run_day(sim_day.load(db, d), s) for d in days]
            skips = sum((r.skipped for r in played), Counter[str]())
            store.save(db, s, [t for r in played for t in r.trades], skips, days)
        rows = store.card_rows(db)
    ready = [s for s in strategies if s.key in rows and rows[s.key].version == store.version(s)]
    for s in strategies:
        if s not in ready:
            print(f"::warning::{s.name}: no result for its current rule, run the full backtest")
    if not ready:
        return 0
    first = min(rows[s.key].last_day for s in ready)
    days = [d for d in sim_day.packed_days(db, today) if d > first]
    trades: dict[str, list[Trade]] = {s.key: [] for s in ready}
    skipped: dict[str, Counter[str]] = {s.key: Counter() for s in ready}
    for d in days:
        sd = sim_day.load(db, d)
        for s in ready:
            if d > rows[s.key].last_day:
                res = run_day(sd, s)
                trades[s.key] += res.trades
                skipped[s.key] += res.skipped
    for s in ready:
        store.append(db, s, trades[s.key], skipped[s.key], days)
    added = sum(len(t) for t in trades.values())
    print(f"{len(days)} new days, {added} trades added", flush=True)
    return added


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--only", action="append", choices=sorted(BY_KEY), help="strategy key")
    ap.add_argument("--from", dest="start", type=date.fromisoformat, default=date(2021, 1, 1))
    ap.add_argument("--to", dest="end", type=date.fromisoformat, default=None)
    ap.add_argument("--cache", type=Path, default=ROOT / ".cache" / "fno-days")
    ap.add_argument("--dry-run", action="store_true", help="print the cards, save nothing")
    ap.add_argument("--append", action="store_true", help="add only the new packed days")
    args = ap.parse_args(argv)
    engine = get_engine()
    if engine is None:
        print("DATABASE_URL is not set", file=sys.stderr)
        return 2
    strategies = [BY_KEY[k] for k in args.only] if args.only else list(ALL)
    if args.append:
        with Session(engine) as db:
            append_new(db, strategies, clock.ist_day(int(time.time())))
        return 0
    args.cache.mkdir(parents=True, exist_ok=True)
    trades: dict[str, list[Trade]] = {s.key: [] for s in strategies}
    skipped: dict[str, Counter[str]] = {s.key: Counter() for s in strategies}
    played: list[date] = []
    started = time.monotonic()
    with Session(engine) as db:
        # The index and India VIX series (a few MB) are read once: held here, the session
        # serves them from memory for every day instead of downloading them again.
        tokens = [config.UNDERLYINGS[0].index_token, config.VIX_TOKEN]
        pinned = list(db.scalars(select(FnoSeries).where(FnoSeries.token.in_(tokens))))
        print(f"{len(pinned)} series loaded", flush=True)
        today = clock.ist_day(int(time.time()))
        days = [
            d
            for d in sim_day.days(db, today)
            if args.start <= d and (args.end is None or d <= args.end)
        ]
        print(f"{len(days)} days, {len(strategies)} strategies", flush=True)
        for i, d in enumerate(days, 1):
            sd = packet(db, d, args.cache)
            if sd is None:
                continue
            played.append(d)
            for s in strategies:
                res = run_day(sd, s)
                trades[s.key] += res.trades
                skipped[s.key] += res.skipped
            if i % 50 == 0:
                print(f"  {i}/{len(days)} days, {time.monotonic() - started:.0f} s", flush=True)
        if not played:
            print("no days played", file=sys.stderr)
            return 1
        for s in strategies:
            c = card(trades[s.key])
            verdict = "PASS" if c.passed else "fail: " + "; ".join(c.reasons)
            print(
                f"{s.name}: train {c.train.trades} trades {c.train.avg_r}R "
                f"Rs {c.train.pnl} | test {c.test.trades} trades {c.test.avg_r}R "
                f"PF {c.test.profit_factor} DD {c.test.max_dd_r}R Rs {c.test.pnl} | {verdict}",
                flush=True,
            )
            if args.dry_run:
                continue
            real = sim_day.real_from(db) if s.pair else None
            tested = [d for d in played if real is None or d >= real]
            store.save(db, s, trades[s.key], skipped[s.key], tested or played)
    print(f"done in {time.monotonic() - started:.0f} s", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
