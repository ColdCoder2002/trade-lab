"""Send NSE delivery figures (delivered qty and delivery %) for every NSE stock to the API.

Daily: the last 7 days (re-sending days is harmless, so a missed run catches up by itself).
Backfill: `--years 5` walks back in windows of trading days, oldest first; if it stops, run it
again with `--from` set to the last window it printed.

Usage:
  python scripts/sync_delivery.py --dry-run [--file sec_bhavdata_full_27112026.csv]
  CRON_SECRET=... python scripts/sync_delivery.py [--years 5 | --from 2021-11-29 --to 2026-11-27]
"""

import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.request
from collections.abc import Iterator
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from backend.integrations.nse import delivery_url, parse_delivery  # noqa: E402

IST = ZoneInfo("Asia/Kolkata")
WINDOW = 60  # weekdays downloaded before each send
CHUNK = 900  # stocks per API request (keeps the body well under Vercel's 4.5 MB)
PAUSE = 0.6  # seconds between NSE downloads: be gentle with their servers

Rows = dict[str, list[list[object]]]


def weekdays(start: date, end: date) -> Iterator[date]:
    d = start
    while d <= end:
        if d.weekday() < 5:
            yield d
        d += timedelta(days=1)


def fetch(day: date) -> str | None:
    """The day's file, or None on a holiday (404). Retries NSE's occasional refusals."""
    req = urllib.request.Request(delivery_url(day), headers={"User-Agent": "Mozilla/5.0"})  # noqa: S310
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=60) as res:  # noqa: S310 (fixed NSE https URL)
                return str(res.read().decode("utf-8", "replace"))
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            time.sleep(5 * (attempt + 1))
        except OSError:
            time.sleep(5 * (attempt + 1))
    raise SystemExit(f"NSE did not send the delivery file for {day}")


def add(rows: Rows, text: str) -> date | None:
    day, figures = parse_delivery(text)
    if day is None:
        return None
    for sym, (qty, pct) in figures.items():
        rows.setdefault(sym, []).append([day.isoformat(), qty, pct])
    return day


def send(api: str, rows: Rows) -> None:
    syms = sorted(rows)
    for i in range(0, len(syms), CHUNK):
        part = {s: rows[s] for s in syms[i : i + CHUNK]}
        req = urllib.request.Request(  # noqa: S310 (our own https API)
            f"{api}/api/cron/delivery",
            data=json.dumps({"exchange": "NSE", "series": part}).encode(),
            headers={
                "Authorization": f"Bearer {os.environ['CRON_SECRET']}",
                "Content-Type": "application/json",
            },
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=120) as res:  # noqa: S310
            print(f"  sent {len(part)} stocks: {res.read().decode()}")


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--file", help="local sec_bhavdata_full CSV (default: download)")
    p.add_argument("--years", type=int, help="backfill this many years up to --to")
    p.add_argument("--from", dest="start", type=date.fromisoformat)
    p.add_argument("--to", dest="end", type=date.fromisoformat)
    p.add_argument("--api", default="https://trade-lab-nse.vercel.app")
    p.add_argument("--dry-run", action="store_true")
    args = p.parse_args()

    if args.file:
        rows: Rows = {}
        day = add(rows, Path(args.file).read_text(encoding="utf-8", errors="replace"))
        print(f"day={day} stocks={len(rows)}")
        if not args.dry_run:
            send(args.api, rows)
        return

    end = args.end or datetime.now(IST).date()
    start = args.start or (
        end - timedelta(days=365 * args.years + 2) if args.years else end - timedelta(days=7)
    )
    days = list(weekdays(start, end))
    print(f"{start} -> {end}: {len(days)} weekdays")
    for w in range(0, len(days), WINDOW):
        window = days[w : w + WINDOW]
        rows = {}
        found = 0
        for d in window:
            text = fetch(d)
            if text and add(rows, text):
                found += 1
            time.sleep(PAUSE)
        print(f"window {window[0]} -> {window[-1]}: {found} trading days, {len(rows)} stocks")
        if rows and not args.dry_run:
            send(args.api, rows)


if __name__ == "__main__":
    main()
