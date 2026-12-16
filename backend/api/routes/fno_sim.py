"""F&O market simulator: past days from stored data and the simulator wallet. No Angel calls.

Every wallet call carries the page's simulated time (`ts`); the server replays up to it and
refuses a clock that goes back or leaves the replayed session."""

import json
from datetime import date
from decimal import Decimal
from typing import Annotated, Literal

from fastapi import APIRouter, Query, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from backend.api.deps import Db, Found
from backend.core.errors import ApiError
from backend.fno.bhav import store as bhav_store
from backend.fno.paper import orders, view
from backend.fno.paper.orders import OrderError, OrderRequest
from backend.fno.paper.service import now_ts
from backend.fno.paper.view import SnapshotOut
from backend.fno.paper.wallet import SIM
from backend.fno.sim import day as sim_day
from backend.fno.sim import service as sim
from backend.fno.sim.day import SimDay, SimDayMissingError
from backend.fno.sim.prices import SimPrices
from backend.fno.sim.service import SimError
from backend.paper import clock

router = APIRouter()

TOKEN = r"^(\d{1,16}|S\d{6}[CP]\d{3,6})$"  # noqa: S105 (contract id pattern)
Price = Annotated[Decimal, Field(gt=0, le=1_000_000, decimal_places=2)]
Ts = Annotated[int, Field(ge=1_500_000_000, le=4_000_000_000)]


def _today() -> date:
    return clock.ist_day(now_ts())


def _rejected(exc: Exception) -> ApiError:
    return ApiError(400, "order_rejected", str(exc))


def _load(db: Session, day: date) -> SimDay:
    if day >= _today():
        raise ApiError(400, "sim_day_not_allowed", "Pick a day before today.")
    try:
        return sim_day.load(db, day)
    except SimDayMissingError as exc:
        raise ApiError(404, "sim_day_missing", str(exc)) from exc


class DaysOut(BaseModel):
    days: list[date]
    real_from: date | None  # recorded option prices from this day
    bhav_from: date | None  # NSE daily prices (bhavcopy) stored from this day
    packet: str  # changes when packed days change: the page adds it to the day URL


@router.get("/api/fno/sim/days", response_model=DaysOut)
def days(found: Found, db: Db) -> DaysOut:
    # packed days (a small list); the long Nifty series is read only before the first pack
    days = sim_day.packed_days(db, _today()) or sim_day.days(db, _today())
    return DaysOut(
        days=days,
        real_from=sim_day.real_from(db),
        bhav_from=bhav_store.first(db),
        packet=f"{sim_day.VERSION}.{bhav_store.stamp(db)}",
    )


@router.get("/api/fno/sim/day")
def day(
    found: Found,
    db: Db,
    date_: Annotated[date, Query(alias="date")],
    v: Annotated[str, Query(max_length=40, pattern=r"^[\w.]*$")] = "",
) -> Response:
    """The packed day the page replays, cached by the browser; `v` (from /days) changes the
    URL whenever packed days change, so a new model or new NSE data is never hidden."""
    del v
    sd = _load(db, date_)
    return Response(
        json.dumps(sd.payload, separators=(",", ":")),
        media_type="application/json",
        headers={"Cache-Control": "private, max-age=86400"},
    )


class SimSnapshotOut(SnapshotOut):
    sim_day: date | None
    clock_ts: int | None


def _snapshot(db: Session, user_id: int, sd: SimDay | None, ts: int | None) -> SimSnapshotOut:
    acc = sim.account(db, user_id)
    now = ts or acc.clock_ts or now_ts()
    quotes = {}
    if sd is not None:
        base = view.snapshot(db, user_id, {}, now, SIM)
        held = sorted({p.token for p in base.positions if p.qty})
        quotes = SimPrices(sd, now).quotes(held)
    snap = view.snapshot(db, user_id, quotes, now, SIM)
    return SimSnapshotOut(**snap.model_dump(), sim_day=acc.day, clock_ts=acc.clock_ts)


def _day_of(db: Session, user_id: int) -> SimDay:
    _, sd = sim.current(db, user_id)
    if sd is None:
        raise ApiError(400, "sim_not_started", "Start a day in the simulator first.")
    return sd


class TsIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    ts: Ts | None = None


@router.post("/api/fno/sim/sync", response_model=SimSnapshotOut)
def sync(body: TsIn, found: Found, db: Db) -> SimSnapshotOut:
    """Replay the wallet up to the page's simulated time, then report (no `ts`: just report)."""
    user, _ = found
    _, sd = sim.current(db, user.id)
    if sd is not None and body.ts is not None:
        try:
            sim.advance(db, user.id, sd, body.ts)
        except SimError as exc:
            db.rollback()
            raise ApiError(409, "sim_clock", str(exc)) from exc
        db.commit()
    return _snapshot(db, user.id, sd, body.ts)


class StartIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    day: date


@router.post("/api/fno/sim/start", response_model=SimSnapshotOut)
def start(body: StartIn, found: Found, db: Db) -> SimSnapshotOut:
    """Replay another day from 09:15; the day in progress is played out to its close first."""
    user, _ = found
    sd = _load(db, body.day)
    sim.start(db, user.id, body.day)
    return _snapshot(db, user.id, sd, sd.open_ts)


@router.post("/api/fno/sim/reset", response_model=SimSnapshotOut)
def reset(found: Found, db: Db) -> SimSnapshotOut:
    """Back to Rs 5 lakh with no day loaded (allowed any time: practice money)."""
    user, _ = found
    sim.reset(db, user.id)
    return _snapshot(db, user.id, None, None)


class OrderIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    ts: Ts
    token: str = Field(min_length=1, max_length=16, pattern=TOKEN)
    side: Literal["buy", "sell"]
    product: Literal["MIS"] = "MIS"  # the simulator replays one day: intraday only
    kind: Literal["MARKET", "LIMIT"]
    lots: int = Field(ge=1, le=orders.MAX_LOTS)
    price: Price | None = None
    target: Price | None = None
    stop: Price | None = None
    trail: Price | None = None


class PlacedOut(BaseModel):
    order: view.OrderOut
    snapshot: SimSnapshotOut


def _checked(db: Session, user_id: int, ts: int) -> SimDay:
    sd = _day_of(db, user_id)
    try:
        sim.check_clock(sim.account(db, user_id), sd, ts)
    except SimError as exc:
        raise ApiError(409, "sim_clock", str(exc)) from exc
    return sd


def _moved(db: Session, user_id: int, ts: int) -> None:
    acc = sim.account(db, user_id)
    acc.clock_ts = max(acc.clock_ts or ts, ts)
    db.commit()


@router.post("/api/fno/sim/orders", response_model=PlacedOut)
def place(body: OrderIn, found: Found, db: Db) -> PlacedOut:
    user, _ = found
    sd = _checked(db, user.id, body.ts)
    req = OrderRequest(
        body.token,
        body.side,
        "MIS",
        body.kind,
        body.lots,
        body.price,
        body.target,
        body.stop,
        body.trail,
    )
    try:
        c = sim.contract(sd, body.token)
        row = orders.place(db, user.id, req, SimPrices(sd, body.ts), body.ts, SIM, c)
    except (OrderError, SimError) as exc:
        db.commit()  # keep what the replay before the check filled
        raise _rejected(exc) from exc
    _moved(db, user.id, body.ts)
    return PlacedOut(order=view.order_out(row), snapshot=_snapshot(db, user.id, sd, body.ts))


@router.delete("/api/fno/sim/orders/{order_id}", response_model=SimSnapshotOut)
def cancel(
    order_id: int, found: Found, db: Db, ts: Annotated[int, Query(ge=1_500_000_000)]
) -> SimSnapshotOut:
    user, _ = found
    sd = _checked(db, user.id, ts)
    try:
        orders.cancel(db, user.id, order_id, ts, SIM)
    except LookupError as exc:
        raise ApiError(404, "order_not_found", "Order not found.") from exc
    except OrderError as exc:
        raise _rejected(exc) from exc
    return _snapshot(db, user.id, sd, ts)


class ExitIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    ts: Ts
    token: str = Field(min_length=1, max_length=16, pattern=TOKEN)
    product: Literal["MIS"] = "MIS"


@router.post("/api/fno/sim/exit", response_model=PlacedOut)
def exit_position(body: ExitIn, found: Found, db: Db) -> PlacedOut:
    user, _ = found
    sd = _checked(db, user.id, body.ts)
    try:
        row = orders.exit_position(
            db, user.id, body.token, "MIS", SimPrices(sd, body.ts), body.ts, SIM
        )
    except OrderError as exc:
        db.commit()
        raise _rejected(exc) from exc
    _moved(db, user.id, body.ts)
    return PlacedOut(order=view.order_out(row), snapshot=_snapshot(db, user.id, sd, body.ts))


class ExitsIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    ts: Ts
    token: str = Field(min_length=1, max_length=16, pattern=TOKEN)
    product: Literal["MIS"] = "MIS"
    stop: Price | None = None
    target: Price | None = None
    trail: Price | None = None


@router.post("/api/fno/sim/exits", response_model=SimSnapshotOut)
def set_exits(body: ExitsIn, found: Found, db: Db) -> SimSnapshotOut:
    user, _ = found
    sd = _checked(db, user.id, body.ts)
    try:
        orders.set_exits(
            db,
            user.id,
            body.token,
            "MIS",
            body.stop,
            body.target,
            body.trail,
            SimPrices(sd, body.ts),
            body.ts,
            SIM,
        )
    except OrderError as exc:
        db.commit()
        raise _rejected(exc) from exc
    _moved(db, user.id, body.ts)
    return _snapshot(db, user.id, sd, body.ts)


class ModifyIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    ts: Ts
    price: Price | None = None


@router.patch("/api/fno/sim/orders/{order_id}", response_model=PlacedOut)
def modify(order_id: int, body: ModifyIn, found: Found, db: Db) -> PlacedOut:
    user, _ = found
    sd = _checked(db, user.id, body.ts)
    try:
        row = orders.modify(db, user.id, order_id, body.price, SimPrices(sd, body.ts), body.ts, SIM)
    except LookupError as exc:
        raise ApiError(404, "order_not_found", "Order not found.") from exc
    except OrderError as exc:
        db.commit()
        raise _rejected(exc) from exc
    _moved(db, user.id, body.ts)
    return PlacedOut(order=view.order_out(row), snapshot=_snapshot(db, user.id, sd, body.ts))


@router.get("/api/fno/sim/trades", response_model=view.TradesOut)
def trades(
    found: Found,
    db: Db,
    contract: Annotated[str, Query(min_length=1, max_length=16, pattern=TOKEN)],
    ts: Annotated[int, Query(ge=1_500_000_000)],
) -> view.TradesOut:
    user, _ = found
    out = view.trades(db, user.id, contract, "MIS", ts, SIM)
    if out is None:
        raise ApiError(404, "no_trades", "No trades in this option.")
    return out
