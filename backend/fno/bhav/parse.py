"""Read one day's NSE F&O bhavcopy (zip) into the compact Nifty record the simulator uses.

Two file formats: the old one (fo{DDMONYYYY}bhav.csv, until 5 Jul 2024) and UDiFF
(BhavCopy_NSE_FO_0_0_0_{YYYYMMDD}_F_0000.csv, from 8 Jul 2024). Only the nearest Nifty expiry
on or after the day is kept, for strikes near the futures close."""

import csv
import io
import statistics
import zipfile
from collections import Counter
from dataclasses import dataclass
from datetime import date, datetime
from typing import Any

UDIFF_FROM = date(2024, 7, 8)
KEEP_POINTS = 1500  # strikes within this many points of the futures close
VERSION = 3  # 2: lot of the nearest option expiry; 3: its premium is the close (expiry day)


class BhavError(Exception):
    """The file is not a bhavcopy we can read, or it has no Nifty contracts."""


@dataclass(frozen=True)
class _Row:
    kind: str  # "FUT" or "OPT"
    expiry: date
    strike: float
    opt: str  # "C", "P" or ""
    o: float
    h: float
    low: float
    c: float
    oi: int
    doi: int
    vol: int
    lot: int | None  # UDiFF only
    contracts: float
    value: float  # rupees traded (options: notional, strike + premium)
    settle: float


def url(day: date) -> str:
    if day >= UDIFF_FROM:
        return f"https://nsearchives.nseindia.com/content/fo/BhavCopy_NSE_FO_0_0_0_{day:%Y%m%d}_F_0000.csv.zip"
    return (
        "https://nsearchives.nseindia.com/content/historical/DERIVATIVES/"
        f"{day:%Y}/{day.strftime('%b').upper()}/fo{day.strftime('%d%b%Y').upper()}bhav.csv.zip"
    )


def _f(v: str) -> float:
    v = (v or "").strip()
    return float(v) if v and v != "-" else 0.0


def _old(r: dict[str, str]) -> _Row | None:
    if r.get("SYMBOL", "").strip() != "NIFTY":
        return None
    inst = r.get("INSTRUMENT", "").strip()
    if inst not in ("FUTIDX", "OPTIDX"):
        return None
    return _Row(
        "FUT" if inst == "FUTIDX" else "OPT",
        datetime.strptime(r["EXPIRY_DT"].strip(), "%d-%b-%Y").date(),
        _f(r.get("STRIKE_PR", "")),
        r.get("OPTION_TYP", "").strip()[:1] if inst == "OPTIDX" else "",
        _f(r["OPEN"]),
        _f(r["HIGH"]),
        _f(r["LOW"]),
        _f(r["CLOSE"]),
        int(_f(r.get("OPEN_INT", ""))),
        int(_f(r.get("CHG_IN_OI", ""))),
        0,
        None,
        _f(r.get("CONTRACTS", "")),
        _f(r.get("VAL_INLAKH", "")) * 100_000,
        _f(r.get("SETTLE_PR", "")),
    )


def _udiff(r: dict[str, str]) -> _Row | None:
    if r.get("TckrSymb", "").strip() != "NIFTY":
        return None
    inst = r.get("FinInstrmTp", "").strip()
    if inst not in ("IDF", "IDO"):
        return None
    lot = int(_f(r.get("NewBrdLotQty", ""))) or None
    vol = int(_f(r.get("TtlTradgVol", "")))
    return _Row(
        "FUT" if inst == "IDF" else "OPT",
        date.fromisoformat(r["XpryDt"].strip()),
        _f(r.get("StrkPric", "")),
        r.get("OptnTp", "").strip()[:1] if inst == "IDO" else "",
        _f(r["OpnPric"]),
        _f(r["HghPric"]),
        _f(r["LwPric"]),
        _f(r["ClsPric"]),
        int(_f(r.get("OpnIntrst", ""))),
        int(_f(r.get("ChngInOpnIntrst", ""))),
        vol,
        lot,
        vol / lot if lot else 0.0,
        _f(r.get("TtlTrfVal", "")),
        _f(r.get("SttlmPric", "")),
    )


def _rows(blob: bytes) -> list[_Row]:
    try:
        z = zipfile.ZipFile(io.BytesIO(blob))
        name = next(n for n in z.namelist() if n.lower().endswith(".csv"))
        text = io.TextIOWrapper(z.open(name), encoding="utf-8-sig")
        reader = csv.DictReader(text)
        udiff = "TckrSymb" in (reader.fieldnames or [])
        out = [(_udiff if udiff else _old)(r) for r in reader]
    except (zipfile.BadZipFile, StopIteration, KeyError, ValueError) as exc:
        raise BhavError(f"unreadable bhavcopy: {type(exc).__name__}") from exc
    return [r for r in out if r is not None]


def _lot(fut: _Row, opts: list[_Row]) -> int:
    """The lot size of these options (one expiry): printed in UDiFF; in old files the notional
    traded / (contracts x (strike + premium)), which NSE fixes per contract, so a lot
    change shows up on the right expiry. The premium is the close: on expiry day the settle
    column holds Nifty's final price instead. Rounded to 5 (75 / 50 / 25 / 65). The near future
    only as a last resort: it may still carry the lot size from before a change."""
    printed = Counter(r.lot for r in opts if r.lot)
    if printed:
        return printed.most_common(1)[0][0]
    each = [
        r.value / (r.contracts * (r.strike + (r.c or r.settle)))
        for r in opts
        if r.contracts >= 1 and r.strike + (r.c or r.settle) > 0 and r.value > 0
    ]
    if each:
        return int(round(statistics.median(each) / 5) * 5)
    if fut.lot:
        return fut.lot
    price = fut.c or fut.o
    if fut.contracts <= 0 or price <= 0:
        raise BhavError("no lot size: nothing traded")
    return int(round(fut.value / (fut.contracts * price) / 5) * 5)


def parse(blob: bytes, day: date) -> dict[str, Any]:
    """The day's record: nearest expiry, lot size, near future OHLC and the options near it."""
    rows = _rows(blob)
    futs = sorted((r for r in rows if r.kind == "FUT" and r.expiry >= day), key=lambda r: r.expiry)
    if not futs:
        raise BhavError("no Nifty future in the file")
    fut = futs[0]
    opts = [r for r in rows if r.kind == "OPT" and r.expiry >= day]
    if not opts:
        raise BhavError("no Nifty options in the file")
    expiry = min(r.expiry for r in opts)
    near = sorted(
        (r for r in opts if r.expiry == expiry and abs(r.strike - fut.c) <= KEEP_POINTS),
        key=lambda r: (r.strike, r.opt),
    )
    return {
        "v": VERSION,
        "day": day.isoformat(),
        "expiry": expiry.isoformat(),
        "lot": _lot(fut, [r for r in opts if r.expiry == expiry]),
        "fut": [fut.o, fut.h, fut.low, fut.c],
        "opts": [[int(r.strike), r.opt, r.o, r.h, r.low, r.c, r.oi, r.doi] for r in near],
    }
