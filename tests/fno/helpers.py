"""Scrip master rows and candles for F&O tests."""

from datetime import date
from typing import Any


def master_row(
    token: str, kind: str, expiry: date, strike: int | None = None, lot: int = 65
) -> dict[str, Any]:
    ex = expiry.strftime("%d%b%Y").upper()
    if kind == "FUT":
        sym, itype = f"NIFTY{expiry:%d%b%y}FUT".upper(), "FUTIDX"
    else:
        sym, itype = f"NIFTY{expiry:%d%b%y}{strike}{kind}".upper(), "OPTIDX"
    return {
        "token": token,
        "symbol": sym,
        "name": "NIFTY",
        "expiry": ex,
        "strike": f"{(strike or -0.01) * 100:.6f}",
        "lotsize": str(lot),
        "instrumenttype": itype,
        "exch_seg": "NFO",
        "tick_size": "5.000000",
    }


def chain(expiry: date, strikes: range, start_token: int) -> list[dict[str, Any]]:
    rows = []
    t = start_token
    for s in strikes:
        for kind in ("CE", "PE"):
            rows.append(master_row(str(t), kind, expiry, s))
            t += 1
    return rows


def five_min_rows(day: date, close: float, n: int = 3) -> list[list[object]]:
    out: list[list[object]] = []
    for i in range(n):
        m = 15 + 5 * i
        out.append(
            [f"{day.isoformat()}T09:{m:02d}:00+05:30", close, close + 5, close - 5, close, 0]
        )
    return out
