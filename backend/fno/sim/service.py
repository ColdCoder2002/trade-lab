"""The simulator wallet: one replayed day at a time, intraday only, its clock only moves forward.

Starting another day first plays the current one out to its close (the 15:15 square-off closes
every position, pending orders expire), so cash carries over and nothing stays open.
"""

from datetime import date
from decimal import Decimal
from typing import cast

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from backend.db.models import FnoSimAccount, FnoSimFill, FnoSimOrder
from backend.fno.paper import service
from backend.fno.paper.service import SyncResult
from backend.fno.paper.types import Contract
from backend.fno.paper.wallet import SIM
from backend.fno.sim import day as sim_day
from backend.fno.sim.day import SimDay
from backend.fno.sim.prices import SimPrices


class SimError(Exception):
    """Shown to the user as is."""


def account(db: Session, user_id: int) -> FnoSimAccount:
    return cast(FnoSimAccount, service.account(db, user_id, SIM))


def lock(db: Session, user_id: int) -> FnoSimAccount:
    return cast(FnoSimAccount, service.lock(db, user_id, SIM))


def contract(sd: SimDay, token: str) -> Contract:
    o = sd.options.get(token)
    if o is None:
        raise SimError("This option is not in the replayed day's chain.")
    return Contract(o.token, o.symbol, o.opt, Decimal(o.strike), sd.expiry, sd.lot_size)


def check_clock(acc: FnoSimAccount, sd: SimDay, ts: int) -> None:
    if acc.day != sd.day:
        raise SimError("Start a day in the simulator first.")
    if not sd.open_ts <= ts <= sd.close_ts:
        raise SimError("That time is outside the replayed session.")
    if acc.clock_ts is not None and ts < acc.clock_ts:
        raise SimError("The simulator clock can't go back.")


def current(db: Session, user_id: int) -> tuple[FnoSimAccount, SimDay | None]:
    acc = account(db, user_id)
    return acc, sim_day.load(db, acc.day) if acc.day else None


def advance(
    db: Session, user_id: int, sd: SimDay, ts: int, extra: tuple[str, ...] = ()
) -> SyncResult:
    """Replay the wallet up to `ts` and move its clock there (no commit)."""
    acc = lock(db, user_id)
    check_clock(acc, sd, ts)
    result = service.sync(db, user_id, SimPrices(sd, ts), ts, extra=extra, commit=False, w=SIM)
    acc.clock_ts = ts
    return result


def start(db: Session, user_id: int, day: date) -> FnoSimAccount:
    """Replay `day` from 09:15 (after finishing the day in progress)."""
    sd = sim_day.load(db, day)
    acc = lock(db, user_id)
    if acc.day is not None:
        old = sim_day.load(db, acc.day)
        end = old.close_ts
        if acc.clock_ts is None or acc.clock_ts < end:
            service.sync(db, user_id, SimPrices(old, end), end, commit=False, w=SIM)
    acc.day, acc.clock_ts, acc.checked_until = day, sd.open_ts, sd.open_ts
    # a new run: what earlier runs did (maybe on this same day) no longer shows as today
    acc.fill_from = (db.scalar(select(func.max(FnoSimFill.id))) or 0) + 1
    acc.order_from = (db.scalar(select(func.max(FnoSimOrder.id))) or 0) + 1
    db.commit()
    return acc


def reset(db: Session, user_id: int) -> FnoSimAccount:
    """Start again with Rs 5 lakh, any time (practice money)."""
    service.reset(db, user_id, SIM)
    acc = lock(db, user_id)
    acc.day = acc.clock_ts = None
    db.commit()
    return acc
