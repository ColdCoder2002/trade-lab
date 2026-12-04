"""Daily F&O data: send today's Nifty index futures / options contracts (from Angel's scrip
master), then record candles + OI in batches until the API says done.

Usage:
  python scripts/sync_fno.py --dry-run [--master path.json]
  CRON_SECRET=... python scripts/sync_fno.py [--api URL] [--contracts-only]
"""

import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from backend.fno.config import BY_KEY  # noqa: E402

MASTER_URL = "https://margincalculator.angelone.in/OpenAPI_File/files/OpenAPIScripMaster.json"
FIELDS = (
    "token",
    "symbol",
    "name",
    "expiry",
    "strike",
    "lotsize",
    "instrumenttype",
    "exch_seg",
    "tick_size",
)


STUCK_BATCHES = 3  # batches in a row without a synced series: stop instead of looping


def load_master(path: str | None) -> list[dict[str, Any]]:
    if path:
        return list(json.loads(Path(path).read_text(encoding="utf-8")))
    with urllib.request.urlopen(MASTER_URL, timeout=120) as res:
        return list(json.loads(res.read()))


def pick(master: list[dict[str, Any]]) -> list[dict[str, Any]]:
    keep = set(BY_KEY)
    return [
        {k: m.get(k) for k in FIELDS}
        for m in master
        if m.get("exch_seg") == "NFO"
        and m.get("name") in keep
        and m.get("instrumenttype") in ("FUTIDX", "OPTIDX")
    ]


def post(api: str, path: str, body: dict[str, Any], timeout: int = 90) -> dict[str, Any]:
    req = urllib.request.Request(  # noqa: S310 (our own https API)
        f"{api}{path}",
        data=json.dumps(body).encode(),
        headers={
            "Authorization": f"Bearer {os.environ['CRON_SECRET']}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as res:  # noqa: S310
                return dict(json.loads(res.read()))
        except (urllib.error.URLError, TimeoutError) as exc:
            if attempt == 2:
                raise
            print(f"retry after: {exc}")
            time.sleep(20)
    raise RuntimeError("unreachable")


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--master", help="local scrip master JSON (default: download)")
    p.add_argument("--api", default="https://trade-lab-nse.vercel.app")
    p.add_argument("--dry-run", action="store_true")
    p.add_argument("--contracts-only", action="store_true", help="skip recording candles")
    args = p.parse_args()

    rows = pick(load_master(args.master))
    kinds = {"FUTIDX": 0, "OPTIDX": 0}
    for r in rows:
        kinds[str(r["instrumenttype"])] += 1
    print(f"futures={kinds['FUTIDX']} options={kinds['OPTIDX']}")
    if args.dry_run:
        return
    if not rows:
        raise SystemExit("no F&O contracts in the scrip master")
    print(post(args.api, "/api/cron/fno/contracts", {"rows": rows}, timeout=120), flush=True)
    if args.contracts_only:
        return

    stuck = 0
    for i in range(1, 121):
        res = post(args.api, "/api/cron/fno/sync", {"budget_s": 45})
        print(f"batch {i}: {res}", flush=True)
        if res["status"] == "skipped":
            print(f"::warning::skipped: {res['reason']}")
            return
        if res["done"]:
            if res["failed"]:
                print(f"::warning::failed: {', '.join(res['failed'])}")
            return
        stuck = 0 if res["synced"] else stuck + 1
        if stuck >= STUCK_BATCHES:
            raise SystemExit(f"no progress in {stuck} batches; failed: {res['failed']}")
        if res["reason"] == "angel_busy":
            time.sleep(30)
    raise SystemExit("did not finish")


if __name__ == "__main__":
    main()
