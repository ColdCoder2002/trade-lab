"""The paper wallet's whole history from its fills: profit or loss per day (the heatmap), every
round trip (the journal) and the capital rules' verdict. No Angel calls."""

import json
from collections import defaultdict
from dataclasses import dataclass
from datetime import date
from decimal import ROUND_HALF_EVEN, Decimal

from sqlalchemy.orm import Session

from backend.analytics.backtest.charges import Charges
from backend.db.models import FnoFillCols, FnoPaperAccount
from backend.fno.paper import capital, ledger, service
from backend.fno.paper.trades import RoundTrip, TradeFill, round_trips
from backend.paper import clock

ZERO = Decimal(0)
CHARGE_PARTS = ("brokerage", "stt", "exchange", "sebi", "stamp", "gst")


def paise(x: Decimal) -> Decimal:
    return x.quantize(Decimal("0.01"), ROUND_HALF_EVEN)


@dataclass(frozen=True)
class DayPnl:
    day: date
    gross: Decimal  # booked by closing fills that day, before charges
    charges: Decimal  # every fill that day
    trades: int  # round trips closed that day
    wins: int  # of those, in profit after charges

    @property
    def net(self) -> Decimal:
        return self.gross - self.charges


@dataclass(frozen=True)
class Trip:
    order_id: int  # the order that opened it: the journal's key
    token: str
    symbol: str
    opt: str
    strike: Decimal
    expiry: date
    product: str
    lot_size: int
    trip: RoundTrip

    @property
    def net(self) -> Decimal:
        return self.trip.gross - paise(self.trip.charges.total)


def _charges(raw: str) -> Charges:
    data = json.loads(raw or "{}")
    return Charges(**{k: Decimal(str(data[k])) for k in CHARGE_PARTS if k in data})


def closes(rows: list[FnoFillCols]) -> tuple[list[capital.Close], dict[date, Decimal]]:
    """Every closing fill with its profit, and the charges paid per day."""
    booked = ledger.closed_by_fill(service.ledger_fills(rows))
    out: list[capital.Close] = []
    charges: dict[date, Decimal] = defaultdict(lambda: ZERO)
    for r, pnl in zip(rows, booked, strict=True):
        charges[r.day] += r.charges
        if pnl or r.role in ("EXIT", "TARGET", "STOP", "SQUAREOFF", "SETTLE"):
            out.append(capital.Close(r.ts, r.day, pnl, r.role == "STOP"))
    return out, dict(charges)


def trips(rows: list[FnoFillCols]) -> list[Trip]:
    """Round trips of every option, oldest first."""
    groups: dict[tuple[str, str], list[FnoFillCols]] = defaultdict(list)
    for r in rows:
        groups[(r.token, r.product)].append(r)
    out: list[Trip] = []
    for fills in groups.values():
        tf = [
            TradeFill(f.ts, f.side, f.role, f.qty, f.price, _charges(f.charges_detail), f.order_id)
            for f in fills
        ]
        f0 = fills[0]
        for t in round_trips(tf):
            out.append(
                Trip(
                    t.fills[0].order_id,
                    f0.token,
                    f0.symbol,
                    f0.opt,
                    f0.strike,
                    f0.expiry,
                    f0.product,
                    f0.lot_size,
                    t,
                )
            )
    out.sort(key=lambda x: (x.trip.opened_ts, x.order_id))
    return out


def days(rows: list[FnoFillCols], all_trips: list[Trip]) -> list[DayPnl]:
    """One entry per day with a fill, oldest first."""
    closed, charges = closes(rows)
    gross: dict[date, Decimal] = defaultdict(lambda: ZERO)
    for c in closed:
        gross[c.day] += c.pnl
    count: dict[date, int] = defaultdict(int)
    wins: dict[date, int] = defaultdict(int)
    for t in all_trips:
        if t.trip.closed_ts is None:
            continue
        d = clock.ist_day(t.trip.closed_ts)
        count[d] += 1
        wins[d] += 1 if t.net > 0 else 0
    return [
        DayPnl(d, paise(gross[d]), paise(charges.get(d, ZERO)), count[d], wins[d])
        for d in sorted(set(gross) | set(charges))
    ]


def gate(db: Session, user_id: int, now: int) -> capital.Gate:
    closed, charges = closes(service.fills(db, user_id))
    acc = db.get(FnoPaperAccount, user_id)
    keep = acc is not None and acc.keep_trading
    return capital.check(closed, charges, clock.ist_day(now), keep_trading=keep)
