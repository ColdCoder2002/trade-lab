"""Send NSE's F&O bhavcopy (Nifty, nearest expiry) to the API: real daily option prices for the
simulator.

Daily: the last 7 days that are not stored yet (a missed run catches up by itself).
Backfill: `--years 5` (or `--from`), oldest first, skipping stored days; safe to run again.
`--redo` fetches stored days again (after a reader fix).

Usage:
  python scripts/sync_bhav.py --dry-run --file fo23OCT2023bhav.csv.zip --day 2023-10-23
  CRON_SECRET=... python scripts/sync_bhav.py --api URL [--years 5 | --from 2021-01-01]
"""

import argparse
import http.client
import json
import os
import sys
import time
import urllib.error
import urllib.request
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from backend.fno.bhav.parse import BhavError, parse, url  # noqa: E402

IST = ZoneInfo("Asia/Kolkata")
BATCH = 20  # days per API request (~15 KB of JSON each)
PAUSE = 0.6  # seconds between NSE downloads: be gentle with their servers
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko)"


def fetch(day: date) -> bytes | None:
    """The day's zip, or None on a holiday (404). Retries NSE's occasional refusals."""
    req = urllib.request.Request(url(day), headers={"User-Agent": UA})  # noqa: S310
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=60) as res:  # noqa: S310 (fixed NSE https URL)
                return bytes(res.read())
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            time.sleep(5 * (attempt + 1))
        except (OSError, http.client.HTTPException):  # also a cut-off download
            time.sleep(5 * (attempt + 1))
    raise SystemExit(f"NSE did not send the F&O bhavcopy for {day}")


def call(api: str, body: dict[str, Any]) -> dict[str, Any]:
    req = urllib.request.Request(  # noqa: S310 (our own API)
        f"{api}/api/cron/fno-bhav",
        data=json.dumps(body).encode(),
        headers={
            "Authorization": f"Bearer {os.environ['CRON_SECRET']}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=120) as res:  # noqa: S310
        out: dict[str, Any] = json.loads(res.read())
        return out


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--file", help="local bhavcopy zip (with --day)")
    p.add_argument("--day", type=date.fromisoformat)
    p.add_argument("--years", type=int, help="backfill this many years up to --to")
    p.add_argument("--from", dest="start", type=date.fromisoformat)
    p.add_argument("--to", dest="end", type=date.fromisoformat)
    p.add_argument("--api", default="http://127.0.0.1:8000")
    p.add_argument("--redo", action="store_true", help="fetch stored days again too")
    p.add_argument("--dry-run", action="store_true")
    args = p.parse_args()

    if args.file:
        rec = parse(Path(args.file).read_bytes(), args.day)
        print(f"{rec['day']}: expiry {rec['expiry']}, lot {rec['lot']}, {len(rec['opts'])} options")
        if not args.dry_run:
            print(call(args.api, {"records": [rec]}))
        return

    end = args.end or datetime.now(IST).date()
    start = args.start or end - timedelta(days=365 * args.years + 2 if args.years else 7)
    have: set[str] = set()
    if not args.dry_run and not args.redo:
        have = set(call(args.api, {"have_from": str(start), "have_to": str(end)})["have"])
    todo = [
        start + timedelta(days=i)
        for i in range((end - start).days + 1)
        if (start + timedelta(days=i)).weekday() < 5 and str(start + timedelta(days=i)) not in have
    ]
    print(f"{start} -> {end}: {len(todo)} weekdays to fetch ({len(have)} already stored)")
    batch: list[dict[str, Any]] = []
    sent = skipped = 0
    for d in todo:
        blob = fetch(d)
        time.sleep(PAUSE)
        if blob is None:
            continue  # holiday
        try:
            batch.append(parse(blob, d))
        except BhavError as e:
            skipped += 1
            print(f"  {d}: skipped ({e})")
            continue
        if len(batch) >= BATCH:
            sent += len(batch) if args.dry_run else call(args.api, {"records": batch})["saved"]
            print(f"  up to {d}: {sent} days stored")
            batch = []
    if batch:
        sent += len(batch) if args.dry_run else call(args.api, {"records": batch})["saved"]
    print(f"done: {sent} days stored, {skipped} skipped")


if __name__ == "__main__":
    main()
