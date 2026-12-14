"""F&O paper trading: snapshot (also applies new prices), orders, exits, reset and the
after-close reconciliation job."""

import logging
from decimal import Decimal
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.api.deps import (
    Angel,
    AngelFactory,
    Db,
    Found,
    angel_client,
    angel_errors,
    client_ip,
    config_or_503,
    get_angel_factory,
)
from backend.api.routes.cron import require_cron
from backend.core import config
from backend.core.errors import ApiError
from backend.db.models import FnoPaperAccount, User
from backend.db.session import get_db
from backend.fno import config as fno_config
from backend.fno.live.chain import dec
from backend.fno.paper import orders, service, view
from backend.fno.paper.orders import OrderError, OrderRequest
from backend.fno.paper.prices import AngelFnoPrices
from backend.fno.paper.view import SnapshotOut
from backend.integrations.angel import AngelClient, AngelError
from backend.paper import clock
from backend.services import api_keys, audit, sessions

log = logging.getLogger("trade_lab.fno_paper")
router = APIRouter()

NIFTY = fno_config.BY_KEY["NIFTY"]
Price = Annotated[Decimal, Field(gt=0, le=1_000_000, decimal_places=2)]


def _prices(client: AngelClient) -> AngelFnoPrices:
    return AngelFnoPrices(client, NIFTY.index_token)


def _rejected(exc: OrderError) -> ApiError:
    return ApiError(400, "order_rejected", str(exc))


@router.post("/api/fno/paper/sync", response_model=SnapshotOut)
def sync(found: Found, db: Db, angel: Angel) -> SnapshotOut:
    """Apply prices since the last check (replaying finished 1-minute candles), then report."""
    user, session = found
    now = service.now_ts()
    try:
        with angel_errors(user, "fno_paper_sync"):
            result = service.sync(db, user.id, _prices(angel_client(angel, session)), now)
    except ApiError as exc:
        if exc.status not in (429, 502):
            raise
        # Angel busy: still show the saved orders and positions; the next sync catches up
        db.rollback()
        return view.snapshot(db, user.id, {}, now)
    return view.snapshot(db, user.id, result.quotes, now)


class OrderIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    token: str = Field(min_length=1, max_length=16, pattern=r"^\d+$")
    side: Literal["buy", "sell"]
    product: Literal["MIS", "NRML"]
    kind: Literal["MARKET", "LIMIT"]
    lots: int = Field(ge=1, le=orders.MAX_LOTS)
    price: Price | None = None
    target: Price | None = None
    stop: Price | None = None
    trail: Price | None = None

    def request(self) -> OrderRequest:
        return OrderRequest(
            self.token,
            self.side,
            self.product,
            self.kind,
            self.lots,
            self.price,
            self.target,
            self.stop,
            self.trail,
        )


class PlacedOut(BaseModel):
    order: view.OrderOut
    snapshot: SnapshotOut


def _after(db: Session, user_id: int, prices: AngelFnoPrices) -> SnapshotOut:
    """The snapshot after a change, with prices for the open positions."""
    now = service.now_ts()
    held = sorted({p.token for p in view.snapshot(db, user_id, {}, now).positions if p.qty})
    return view.snapshot(db, user_id, prices.quotes(held) if held else {}, now)


@router.post("/api/fno/paper/orders", response_model=PlacedOut)
def place(body: OrderIn, found: Found, db: Db, angel: Angel) -> PlacedOut:
    user, session = found
    prices = _prices(angel_client(angel, session))
    try:
        with angel_errors(user, "fno_paper_order"):
            row = orders.place(db, user.id, body.request(), prices, service.now_ts())
            snap = _after(db, user.id, prices)
    except OrderError as exc:
        db.commit()  # keep what the sync before the check filled
        raise _rejected(exc) from exc
    log.info(
        "fno_paper_order", extra={"user_id": user.id, "order_id": row.id, "status": row.status}
    )
    return PlacedOut(order=view.order_out(row), snapshot=snap)


@router.delete("/api/fno/paper/orders/{order_id}", response_model=SnapshotOut)
def cancel(order_id: int, found: Found, db: Db) -> SnapshotOut:
    user, _ = found
    try:
        orders.cancel(db, user.id, order_id, service.now_ts())
    except LookupError as exc:
        raise ApiError(404, "order_not_found", "Order not found.") from exc
    except OrderError as exc:
        raise _rejected(exc) from exc
    return view.snapshot(db, user.id, {}, service.now_ts())


class ExitIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    token: str = Field(min_length=1, max_length=16, pattern=r"^\d+$")
    product: Literal["MIS", "NRML"]


@router.post("/api/fno/paper/exit", response_model=PlacedOut)
def exit_position(body: ExitIn, found: Found, db: Db, angel: Angel) -> PlacedOut:
    user, session = found
    prices = _prices(angel_client(angel, session))
    try:
        with angel_errors(user, "fno_paper_exit"):
            row = orders.exit_position(
                db, user.id, body.token, body.product, prices, service.now_ts()
            )
            snap = _after(db, user.id, prices)
    except OrderError as exc:
        db.commit()  # keep what the sync before the check filled
        raise _rejected(exc) from exc
    return PlacedOut(order=view.order_out(row), snapshot=snap)


class ExitsIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    token: str = Field(min_length=1, max_length=16, pattern=r"^\d+$")
    product: Literal["MIS", "NRML"]
    stop: Price | None = None
    target: Price | None = None
    trail: Price | None = None


@router.post("/api/fno/paper/exits", response_model=SnapshotOut)
def set_exits(body: ExitsIn, found: Found, db: Db, angel: Angel) -> SnapshotOut:
    """Set, change or remove an open position's stop loss / target / trailing stop."""
    user, session = found
    prices = _prices(angel_client(angel, session))
    try:
        with angel_errors(user, "fno_paper_exits"):
            orders.set_exits(
                db,
                user.id,
                body.token,
                body.product,
                body.stop,
                body.target,
                body.trail,
                prices,
                service.now_ts(),
            )
            return _after(db, user.id, prices)
    except OrderError as exc:
        db.commit()  # keep what the sync before the check filled
        raise _rejected(exc) from exc


class ConvertIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    token: str = Field(min_length=1, max_length=16, pattern=r"^\d+$")


@router.post("/api/fno/paper/convert", response_model=SnapshotOut)
def convert(body: ConvertIn, found: Found, db: Db, angel: Angel) -> SnapshotOut:
    """Hold an intraday position overnight (MIS -> NRML), before 15:15."""
    user, session = found
    prices = _prices(angel_client(angel, session))
    try:
        with angel_errors(user, "fno_paper_convert"):
            orders.convert(db, user.id, body.token, prices, service.now_ts())
            return _after(db, user.id, prices)
    except OrderError as exc:
        db.commit()  # keep what the sync before the check filled
        raise _rejected(exc) from exc


class ModifyIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    price: Price | None = None  # None: send it at market


@router.patch("/api/fno/paper/orders/{order_id}", response_model=PlacedOut)
def modify(order_id: int, body: ModifyIn, found: Found, db: Db, angel: Angel) -> PlacedOut:
    """Change a pending order's limit price, or send it at market."""
    user, session = found
    prices = _prices(angel_client(angel, session))
    try:
        with angel_errors(user, "fno_paper_modify"):
            row = orders.modify(db, user.id, order_id, body.price, prices, service.now_ts())
            snap = _after(db, user.id, prices)
    except LookupError as exc:
        raise ApiError(404, "order_not_found", "Order not found.") from exc
    except OrderError as exc:
        db.commit()
        raise _rejected(exc) from exc
    return PlacedOut(order=view.order_out(row), snapshot=snap)


@router.get("/api/fno/paper/trades", response_model=view.TradesOut)
def trades(
    found: Found,
    db: Db,
    contract: Annotated[str, Query(min_length=1, max_length=16, pattern=r"^\d+$")],
    product: Literal["MIS", "NRML"],
) -> view.TradesOut:
    """Today's round trips of one option: prices, what closed each, every charge (no Angel)."""
    user, _ = found
    out = view.trades(db, user.id, contract, product, service.now_ts())
    if out is None:
        raise ApiError(404, "no_trades", "No trades in this option.")
    return out


@router.post("/api/fno/paper/reset", response_model=SnapshotOut)
def reset(found: Found, db: Db, angel: Angel, request: Request) -> SnapshotOut:
    """Start again with Rs 5 lakh: only when nothing is open and the cash cannot buy one lot."""
    user, session = found
    now = service.now_ts()
    client = angel_client(angel, session)
    prices = _prices(client)
    try:
        with angel_errors(user, "fno_paper_reset"):
            service.sync(db, user.id, prices, now)
            spot = dec(client.quotes_full("NSE", [NIFTY.index_token])[0].get("ltp"))
            one_lot = orders.atm_lot(db, prices, NIFTY.key, spot, now)
    except OrderError as exc:
        raise _rejected(exc) from exc
    except IndexError as exc:
        raise ApiError(502, "angel_unavailable", "No Nifty price right now. Try again.") from exc
    acc = service.lock(db, user.id)
    book = service.build_book(db, user.id, acc.opening, clock.ist_day(now))
    why = service.reset_allowed(book, len(service.live_orders(db, user.id)), one_lot)
    if why is not None:
        raise ApiError(400, "reset_not_allowed", why)
    service.reset(db, user.id)
    audit.record(
        db,
        "fno_paper_reset",
        user_id=user.id,
        client_code=user.client_code,
        ip=client_ip(request),
        request=request,
    )
    return view.snapshot(db, user.id, {}, now)


class ReconcileOut(BaseModel):
    users: int
    synced: int
    skipped: int
    fills: int
    failed: int


@router.post(
    "/api/cron/fno-paper-reconcile",
    response_model=ReconcileOut,
    dependencies=[Depends(require_cron)],
)
def reconcile(
    db: Annotated[Session, Depends(get_db)],
    angel: Annotated[AngelFactory, Depends(get_angel_factory)],
) -> ReconcileOut:
    """After the close: replay the day's 1-minute candles (stops, targets, square-off, expiry)
    for every F&O wallet, each with its own Angel session. Users without a session today are
    reconciled on their next visit."""
    key = config_or_503(config.session_key)
    users = list(db.scalars(select(User).join(FnoPaperAccount, FnoPaperAccount.user_id == User.id)))
    out = ReconcileOut(users=len(users), synced=0, skipped=0, fills=0, failed=0)
    now = service.now_ts()
    for user in users:
        session = sessions.latest_for_client(db, user.client_code)
        api_key = api_keys.for_user(user, key)
        if session is None or api_key is None:
            out.skipped += 1
            continue
        try:
            client = angel(api_key, sessions.angel_jwt(session, key))
            result = service.sync(db, user.id, _prices(client), now)
        except AngelError as exc:
            db.rollback()
            out.failed += 1
            log.warning("fno_paper_reconcile_failed", extra={"user_id": user.id, "error": str(exc)})
            continue
        out.synced += 1
        out.fills += len(result.fills)
        problems = service.reconcile_check(db, user.id, clock.ist_day(now))
        if problems:
            log.error("fno_paper_mismatch", extra={"user_id": user.id, "problems": problems})
    service.purge_orders(db, clock.ist_day(now))
    db.commit()
    log.info("fno_paper_reconcile", extra=out.model_dump())
    return out
