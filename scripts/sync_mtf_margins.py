"""Send today's MTF-eligible stocks and their margin % (VaR + ELM) from NSE's daily VaR file.

Eligible: Nifty Total Market members (a proxy for SEBI's liquid "Group I" stocks) with a margin
under MTF_MAX_MARGIN. Leverage per stock = 100 / margin, capped at 4x in the app.

Usage:
  python scripts/sync_mtf_margins.py --dry-run [--file C_VAR1_26112026_1.DAT]
  CRON_SECRET=... python scripts/sync_mtf_margins.py
"""

import argparse
import csv
import json
import os
import sys
import urllib.request
from datetime import date, datetime, timedelta
from decimal import Decimal
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from backend.reference.paper import MTF_MAX_MARGIN  # noqa: E402
from backend.services.indices import COVERAGE  # noqa: E402

VAR_URL = "https://nsearchives.nseindia.com/archives/nsccl/var/C_VAR1_{d:%d%m%Y}_1.DAT"
IST = ZoneInfo("Asia/Kolkata")


def eligible_symbols() -> set[str]:
    out: set[str] = set()
    for name in COVERAGE:
        with (ROOT / "data" / "indices" / name).open(encoding="utf-8-sig") as f:
            out |= {r["Symbol"].strip() for r in csv.DictReader(f)}
    return out


def parse(text: str, allowed: set[str]) -> tuple[date, dict[str, Decimal]]:
    """Header `10,DDMMYYYY,...`; rows `20,SYMBOL,SERIES,ISIN,..., applicable margin %` (last)."""
    day: date | None = None
    out: dict[str, Decimal] = {}
    for line in text.splitlines():
        cols = [c.strip() for c in line.split(",")]
        if cols[0] == "10" and len(cols) > 1:
            day = datetime.strptime(cols[1], "%d%m%Y").date()
        elif cols[0] == "20" and len(cols) >= 10 and cols[2] == "EQ" and cols[1] in allowed:
            margin = Decimal(cols[9])
            if 0 < margin < MTF_MAX_MARGIN:
                out[cols[1]] = margin
    if day is None:
        raise SystemExit("not a VaR file: no header row")
    return day, out


def download(today: date) -> str:
    """The latest beginning-of-day file, looking back a week for holidays."""
    for back in range(8):
        d = today - timedelta(days=back)
        url = VAR_URL.format(d=d)
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})  # noqa: S310
        try:
            with urllib.request.urlopen(req, timeout=60) as res:  # noqa: S310 (fixed NSE https URL)
                return str(res.read().decode("ascii", "replace"))
        except OSError:
            continue
    raise SystemExit("no NSE VaR file in the last 8 days")


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--file", help="local VaR file (default: download the latest)")
    p.add_argument("--api", default="https://trade-lab-nse.vercel.app")
    p.add_argument("--dry-run", action="store_true")
    args = p.parse_args()

    text = (
        Path(args.file).read_text(encoding="ascii", errors="replace")
        if args.file
        else download(datetime.now(IST).date())
    )
    day, margins = parse(text, eligible_symbols())
    print(f"day={day} eligible={len(margins)}")
    if args.dry_run:
        return
    payload = {"day": day.isoformat(), "margins": {s: str(m) for s, m in margins.items()}}
    req = urllib.request.Request(  # noqa: S310 (our own https API)
        f"{args.api}/api/cron/mtf-margins",
        data=json.dumps(payload).encode(),
        headers={
            "Authorization": f"Bearer {os.environ['CRON_SECRET']}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=120) as res:  # noqa: S310
        print(res.read().decode())


if __name__ == "__main__":
    main()
