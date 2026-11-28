"""Build the instrument payload (Angel scrip master + index CSVs + NSE equity list) and send it to
the API.

Usage:
  python scripts/sync_instruments.py --dry-run [--master path.json]
  CRON_SECRET=... python scripts/sync_instruments.py --api https://trade-lab-nse.vercel.app
"""

import argparse
import csv
import json
import os
import sys
import urllib.request
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from backend.services.indices import COVERAGE, INDICES, THEMES  # noqa: E402

MASTER_URL = "https://margincalculator.angelone.in/OpenAPI_File/files/OpenAPIScripMaster.json"
CSV_DIR = ROOT / "data" / "indices"
EQUITY_CSV = ROOT / "data" / "equities" / "EQUITY_L.csv"  # every NSE stock with its company name


def load_master(path: str | None) -> list[dict[str, Any]]:
    if path:
        return list(json.loads(Path(path).read_text(encoding="utf-8")))
    with urllib.request.urlopen(MASTER_URL, timeout=120) as res:
        return list(json.loads(res.read()))


def read_csv(name: str) -> list[dict[str, str]]:
    with (CSV_DIR / name).open(encoding="utf-8-sig") as f:
        return [{k.strip(): (v or "").strip() for k, v in r.items()} for r in csv.DictReader(f)]


def company_names() -> dict[str, str]:
    """Symbol -> company name for every NSE-listed stock (fills names outside the index lists)."""
    if not EQUITY_CSV.exists():
        return {}
    with EQUITY_CSV.open(encoding="utf-8-sig") as f:
        rows = [{k.strip(): (v or "").strip() for k, v in r.items()} for r in csv.DictReader(f)]
    return {
        r["SYMBOL"]: r["NAME OF COMPANY"]
        for r in rows
        if r.get("SYMBOL") and r.get("NAME OF COMPANY")
    }


def build(master: list[dict[str, Any]]) -> dict[str, Any]:
    nse = [m for m in master if m.get("exch_seg") == "NSE"]
    eq = {m["symbol"][:-3]: m for m in nse if str(m.get("symbol", "")).endswith("-EQ")}
    # index members trading in another series (BE: trade-to-trade, RR: REITs, IV: InvITs)
    other = {
        str(m["symbol"]).rsplit("-", 1)[0]: m
        for m in nse
        if str(m.get("symbol", "")).rsplit("-", 1)[-1] in {"BE", "RR", "IV", "BZ"}
    }
    index_tokens = {m["token"] for m in nse if m.get("instrumenttype") == "AMXIDX"}

    info: dict[str, tuple[str, str]] = {}  # symbol -> (company name, industry)
    members: dict[str, list[str]] = {}
    missing: dict[str, list[str]] = {}
    for idx in INDICES:
        if not idx.csv:
            continue
        rows = read_csv(idx.csv)
        syms = []
        for r in rows:
            sym = r["Symbol"]
            info.setdefault(sym, (r.get("Company Name", ""), r.get("Industry", "")))
            if sym not in eq and sym in other:
                eq[sym] = other[sym]
            if sym in eq:
                syms.append(sym)
            else:
                missing.setdefault(idx.symbol, []).append(sym)
        members[idx.symbol] = syms

    for name in COVERAGE:
        for r in read_csv(name):
            info.setdefault(r["Symbol"], (r.get("Company Name", ""), r.get("Industry", "")))
    for label, files in THEMES:
        for name in files:
            for r in read_csv(name):
                sym = r["Symbol"]
                info[sym] = (info.get(sym, (r.get("Company Name", ""), ""))[0], label)

    names = company_names()
    items = []
    for sym, m in sorted(eq.items()):
        name, industry = info.get(sym, ("", ""))
        name = name or names.get(sym) or str(m.get("name") or sym)
        items.append(
            {
                "token": m["token"],
                "symbol": sym,
                "name": name[:160],
                "kind": "EQ",
                "industry": industry,
            }
        )
    taken = set(eq)
    for idx in INDICES:
        if idx.token not in index_tokens:
            print(f"warning: index token missing in master: {idx.symbol}", file=sys.stderr)
            continue
        if idx.symbol in taken:
            raise SystemExit(f"index key clashes with a stock symbol: {idx.symbol}")
        items.append(
            {
                "token": idx.token,
                "symbol": idx.symbol,
                "name": idx.name,
                "kind": "INDEX",
                "industry": "",
            }
        )
    for idx_sym, syms in missing.items():
        print(f"warning: {idx_sym}: not in Angel EQ list: {', '.join(syms)}", file=sys.stderr)
    return {"instruments": items, "members": members}


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--master", help="local scrip master JSON (default: download)")
    p.add_argument("--api", default="https://trade-lab-nse.vercel.app")
    p.add_argument("--dry-run", action="store_true")
    args = p.parse_args()

    payload = build(load_master(args.master))
    kinds = {"EQ": 0, "INDEX": 0}
    for i in payload["instruments"]:
        kinds[i["kind"]] += 1
    print(f"stocks={kinds['EQ']} indices={kinds['INDEX']}")
    print("members=" + ", ".join(f"{k}:{len(v)}" for k, v in payload["members"].items()))
    if args.dry_run:
        return

    secret = os.environ["CRON_SECRET"]
    req = urllib.request.Request(  # noqa: S310 (our own https API)
        f"{args.api}/api/cron/instruments",
        data=json.dumps(payload).encode(),
        headers={"Authorization": f"Bearer {secret}", "Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=120) as res:  # noqa: S310
        print(res.read().decode())


if __name__ == "__main__":
    main()
