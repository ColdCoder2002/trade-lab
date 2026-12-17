"""Market movers for a stock universe: every member's live quote with volume and 52-week range,
fetched in FULL mode, 50 stocks per Angel call."""

import time
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from typing import Any, Literal

from sqlalchemy.orm import Session

from backend.db.models import Instrument
from backend.integrations.angel import QUOTE_BATCH, AngelClient
from backend.services import instruments

Universe = Literal["large", "mid", "small", "nifty100", "nifty500"]

# universe -> index lists whose members make it up (Nifty 100 = Nifty 50 + Next 50)
UNIVERSES: dict[Universe, tuple[str, ...]] = {
    "large": ("NIFTY50", "NIFTYNXT50"),
    "nifty100": ("NIFTY50", "NIFTYNXT50"),
    "mid": ("NIFTYMID150",),
    "small": ("NIFTYSML250",),
    "nifty500": ("NIFTY500",),
}


@dataclass(frozen=True)
class Row:
    symbol: str
    name: str
    industry: str
    token: str
    ltp: Decimal
    prev_close: Decimal
    change: Decimal
    change_pct: Decimal
    volume: int
    high52: Decimal | None
    low52: Decimal | None


# index membership changes a few times a year: each process reads a universe at most every
# few hours, not on every poll (up to 500 rows; Supabase counts every byte sent out)
_MEMBERS: dict[str, tuple[float, list[Instrument]]] = {}
MEMBERS_TTL_S = 6 * 3600


def members(db: Session, universe: Universe) -> list[Instrument]:
    hit = _MEMBERS.get(universe)
    if hit is not None and time.monotonic() - hit[0] < MEMBERS_TTL_S:
        return list(hit[1])
    seen: dict[str, Instrument] = {}
    for idx in UNIVERSES[universe]:
        for i in instruments.members(db, idx):
            seen.setdefault(i.token, i)
    out = sorted(seen.values(), key=lambda i: i.symbol)
    _MEMBERS[universe] = (time.monotonic(), out)
    return list(out)


def _dec(v: Any) -> Decimal | None:
    try:
        d = Decimal(str(v))
    except (InvalidOperation, ValueError):
        return None
    return d if d.is_finite() else None


def quotes(client: AngelClient, insts: list[Instrument]) -> list[Row]:
    by_token = {i.token: i for i in insts}
    tokens = list(by_token)
    out: list[Row] = []
    for start in range(0, len(tokens), QUOTE_BATCH):
        for q in client.quotes_full("NSE", tokens[start : start + QUOTE_BATCH]):
            inst = by_token.get(str(q.get("symbolToken", "")))
            ltp, prev = _dec(q.get("ltp")), _dec(q.get("close"))
            if inst is None or ltp is None or prev is None:
                continue
            change = ltp - prev
            pct = (change / prev * 100).quantize(Decimal("0.01")) if prev else Decimal("0.00")
            vol = _dec(q.get("tradeVolume"))
            out.append(
                Row(
                    symbol=inst.symbol,
                    name=inst.name,
                    industry=inst.industry,
                    token=inst.token,
                    ltp=ltp,
                    prev_close=prev,
                    change=change,
                    change_pct=pct,
                    volume=int(vol) if vol is not None else 0,
                    high52=_dec(q.get("52WeekHigh")),
                    low52=_dec(q.get("52WeekLow")),
                )
            )
    return out
