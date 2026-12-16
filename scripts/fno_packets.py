"""Pack every stored day for the simulator once (fno_sim_days), so the page reads one small
packet instead of the long Nifty series.

Runs nightly in the delivery job after the bhavcopy (a new bhav day drops its old packet) and
by hand after a packet version change. The index and India VIX series are read once and kept
in the session; days already packed at this version are skipped.

Usage:
  DATABASE_URL=... python scripts/fno_packets.py [--from 2021-01-01] [--limit 50]
"""

import argparse
import sys
import time
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from sqlalchemy import select  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from backend.db.models import FnoSeries, FnoSimDay, utcnow  # noqa: E402
from backend.db.session import get_engine  # noqa: E402
from backend.fno import config  # noqa: E402
from backend.fno.sim import day as sim_day  # noqa: E402
from backend.fno.sim.day import SimDayMissingError  # noqa: E402
from backend.paper import clock  # noqa: E402

COMMIT_EVERY = 20


def missing(db: Session, today: date, start: date) -> list[date]:
    """Stored days with no packet at this version (oldest first)."""
    have = set(db.scalars(select(FnoSimDay.day).where(FnoSimDay.version == sim_day.VERSION)))
    return [d for d in sim_day.days(db, today) if d >= start and d not in have]


def pack_days(db: Session, days: list[date]) -> tuple[int, int]:
    """Build and store each day's packet; returns (packed, skipped)."""
    packed = skipped = 0
    for i, d in enumerate(days, 1):
        try:
            payload = sim_day.build(db, d)
        except SimDayMissingError as exc:
            print(f"  {d}: skipped ({exc})", flush=True)
            skipped += 1
            continue
        blob = sim_day.pack(payload)
        row = db.get(FnoSimDay, d)
        if row is None:
            db.add(FnoSimDay(day=d, version=sim_day.VERSION, payload=blob, built_at=utcnow()))
        else:
            row.version, row.payload, row.built_at = sim_day.VERSION, blob, utcnow()
        packed += 1
        if i % COMMIT_EVERY == 0:
            db.commit()
            print(f"  {i}/{len(days)}", flush=True)
    db.commit()
    return packed, skipped


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--from", dest="start", type=date.fromisoformat, default=date(2021, 1, 1))
    ap.add_argument("--limit", type=int, default=0, help="pack at most this many days")
    args = ap.parse_args(argv)
    engine = get_engine()
    if engine is None:
        print("DATABASE_URL is not set", file=sys.stderr)
        return 2
    started = time.monotonic()
    with Session(engine, expire_on_commit=False) as db:
        # read once (~6 MB), kept by the session (expire_on_commit=False) for every day
        tokens = [config.UNDERLYINGS[0].index_token, config.VIX_TOKEN]
        pinned = list(db.scalars(select(FnoSeries).where(FnoSeries.token.in_(tokens))))
        today = clock.ist_day(int(time.time()))
        todo = missing(db, today, args.start)
        if args.limit:
            todo = todo[: args.limit]
        print(f"{len(pinned)} series held, {len(todo)} days to pack", flush=True)
        packed, skipped = pack_days(db, todo)
    print(f"packed {packed}, skipped {skipped} in {time.monotonic() - started:.0f} s")
    return 0


if __name__ == "__main__":
    sys.exit(main())
