"""Paper trading: wallet snapshot (also applies new prices), orders, exits, reset and the
after-market reconciliation job."""

import logging
from datetime import date, datetime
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
    instrument,
)
from backend.api.routes.cron import require_cron
from backend.core import config
from backend.core.errors import ApiError
from backend.db.models import MtfMargin, PaperAccount, User
from backend.db.session import get_db
from backend.integrations.angel import AngelError
from backend.paper import clock
from backend.reference import paper as rules
from backend.services import (
    api_keys,
    audit,
    mtf,
    paper,
    paper_analysis,
    paper_orders,
    paper_view,
    sessions,
)
from backend.services.paper_orders import Changes, OrderError, OrderRequest
from backend.services.paper_prices import AngelPrices
from backend.services.paper_view import FillOut, OrderOut, SnapshotOut

log = logging.getLogger("trade_lab.paper")
router = APIRouter()

Price = Annotated[Decimal, Field(gt=0, le=10_000_000, decimal_places=2)]


def _rejected(exc: OrderError) -> ApiError:
    return ApiError(400, "order_rejected", str(exc))


def _snapshot(db: Session, user_id: int, result: paper.SyncResult, now: int) -> SnapshotOut:
    return paper_view.snapshot(
        db, user_id, result.quotes, result.fills, clock.ist_day(now), now, clock.is_open(now)
    )


@router.post("/api/paper/sync", response_model=SnapshotOut)
def sync(found: Found, db: Db, angel: Angel) -> SnapshotOut:
    """Apply prices since the last check (replaying missed 1-minute candles), then report."""
    user, session = found
    now = paper.now_ts()
    with angel_errors(user, "paper_sync"):
        result = paper.sync(db, user.id, AngelPrices(angel_client(angel, session)), now)
    return _snapshot(db, user.id, result, now)


class OrderIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    symbol: str = Field(min_length=1, max_length=40)
    side: Literal["buy", "sell"]
    product: Literal["CNC", "MIS", "MTF"]
    kind: Literal["MARKET", "LIMIT", "SL", "SLM"]
    qty: int = Field(ge=1, le=1_000_000)
    price: Price | None = None
    trigger: Price | None = None
    target: Price | None = None
    stop: Price | None = None
    source: Literal["manual", "board", "chart"] = "manual"
    journal_entry_id: int | None = None

    def request(self) -> OrderRequest:
        return OrderRequest(
            self.side,
            self.product,
            self.kind,
            self.qty,
            self.price,
            self.trigger,
            self.target,
            self.stop,
            self.source,
            self.journal_entry_id,
        )


class PreviewOut(BaseModel):
    ref_price: str
    margin: str
    charges: str
    required: str
    available: str
    enough: bool
    amo: bool
    valid_day: str
    leverage: str  # of this product (1 for delivery)
    funded: str  # MTF: the broker-funded part of a buy
    interest_day: str  # MTF: interest a day on the funded part


@router.post("/api/paper/preview", response_model=PreviewOut)
def preview(body: OrderIn, found: Found, db: Db, angel: Angel) -> PreviewOut:
    user, session = found
    inst = instrument(db, body.symbol)
    now = paper.now_ts()
    try:
        with angel_errors(user, "paper_preview"):
            pv = paper_orders.preview(
                db, user.id, inst, body.request(), AngelPrices(angel_client(angel, session)), now
            )
    except OrderError as exc:
        raise _rejected(exc) from exc
    required = pv.margin + pv.charges
    day = clock.ist_day(now)
    funded = (
        pv.ref_price * body.qty - pv.margin if body.product == "MTF" and body.side == "buy" else 0
    )
    return PreviewOut(
        ref_price=str(pv.ref_price),
        margin=str(pv.margin),
        charges=str(pv.charges),
        required=str(required),
        available=str(pv.available),
        enough=required <= pv.available,
        amo=pv.amo,
        valid_day=pv.valid_day,
        leverage=f"{pv.leverage.normalize():f}"
        if pv.leverage == pv.leverage.to_integral()
        else f"{pv.leverage:.2f}",
        funded=f"{funded:.2f}",
        interest_day=f"{Decimal(funded) * rules.MTF_DAILY_RATE.at(day):.2f}",
    )


@router.post("/api/paper/orders", response_model=OrderOut)
def place(body: OrderIn, found: Found, db: Db, angel: Angel) -> OrderOut:
    user, session = found
    inst = instrument(db, body.symbol)
    try:
        with angel_errors(user, "paper_order"):
            row = paper_orders.place(
                db,
                user.id,
                inst,
                body.request(),
                AngelPrices(angel_client(angel, session)),
                paper.now_ts(),
            )
    except OrderError as exc:
        raise _rejected(exc) from exc
    log.info("paper_order", extra={"user_id": user.id, "order_id": row.id, "status": row.status})
    return paper_view.order_out(row)


class ChangesIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    qty: int | None = Field(default=None, ge=1, le=1_000_000)
    kind: Literal["MARKET", "LIMIT", "SL", "SLM"] | None = None
    price: Price | None = None
    trigger: Price | None = None
    target: Price | None = None
    stop: Price | None = None
    clear_target: bool = False
    clear_stop: bool = False


def _not_found() -> ApiError:
    return ApiError(404, "order_not_found", "Order not found.")


@router.patch("/api/paper/orders/{order_id}", response_model=OrderOut)
def modify(order_id: int, body: ChangesIn, found: Found, db: Db, angel: Angel) -> OrderOut:
    user, session = found
    try:
        current = paper_orders.own(db, user.id, order_id)
        inst = instrument(db, current.symbol)
        with angel_errors(user, "paper_modify"):
            row = paper_orders.modify(
                db,
                user.id,
                order_id,
                Changes(**body.model_dump()),
                inst,
                AngelPrices(angel_client(angel, session)),
                paper.now_ts(),
            )
    except LookupError as exc:
        raise _not_found() from exc
    except OrderError as exc:
        raise _rejected(exc) from exc
    return paper_view.order_out(row)


@router.delete("/api/paper/orders/{order_id}", response_model=OrderOut)
def cancel(order_id: int, found: Found, db: Db) -> OrderOut:
    user, _ = found
    try:
        row = paper_orders.cancel(db, user.id, order_id)
    except LookupError as exc:
        raise _not_found() from exc
    except OrderError as exc:
        raise _rejected(exc) from exc
    return paper_view.order_out(row)


class ExitIn(BaseModel):
    symbol: str = Field(min_length=1, max_length=40)
    product: Literal["CNC", "MIS", "MTF"]


@router.post("/api/paper/exit", response_model=OrderOut)
def exit_position(body: ExitIn, found: Found, db: Db, angel: Angel) -> OrderOut:
    user, session = found
    inst = instrument(db, body.symbol)
    try:
        with angel_errors(user, "paper_exit"):
            row = paper_orders.exit_position(
                db,
                user.id,
                inst,
                body.product,
                AngelPrices(angel_client(angel, session)),
                paper.now_ts(),
            )
    except OrderError as exc:
        raise _rejected(exc) from exc
    return paper_view.order_out(row)


class ResetOut(BaseModel):
    opening: str
    resets: int


@router.post("/api/paper/reset", response_model=ResetOut)
def reset(found: Found, db: Db, request: Request) -> ResetOut:
    user, _ = found
    acc = paper.reset(db, user.id)
    audit.record(
        db,
        "paper_reset",
        user_id=user.id,
        client_code=user.client_code,
        ip=client_ip(request),
        request=request,
    )
    return ResetOut(opening=f"{acc.opening:.2f}", resets=acc.resets)


@router.get("/api/paper/trades", response_model=list[FillOut])
def trades(
    found: Found,
    db: Db,
    before: int | None = None,
    limit: Annotated[int, Query(ge=1, le=500)] = 100,
) -> list[FillOut]:
    """All past trades, newest first (page with `before` = the last id seen)."""
    return paper_view.history(db, found[0].id, limit, before)


class MtfInfoOut(BaseModel):
    eligible: bool
    leverage: str | None  # this stock's MTF leverage, e.g. "2.86"
    margin: str | None  # NSE margin % (VaR + ELM)
    day: str | None  # date of the NSE file


class ChargesIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    product: Literal["CNC", "MIS", "MTF"]
    side: Literal["buy", "sell"]
    qty: Annotated[int, Field(gt=0, le=1_000_000)]
    price: Price
    day: date | None = None  # rates in force that day; today when left out


class ChargesOut(BaseModel):
    brokerage: str
    stt: str
    exchange: str
    sebi: str
    stamp: str
    dp: str
    gst: str
    total: str


@router.post("/api/paper/charges", response_model=ChargesOut)
def charges(body: ChargesIn, found: Found, db: Db) -> ChargesOut:
    """Every charge on one trade under the user's broker plan: a past fill or a sale now."""
    acc = paper.account(db, found[0].id)
    day = body.day or clock.ist_day(paper.now_ts())
    ch = paper.paper_charges(
        paper.profile(db, acc), body.product, body.side, body.qty, body.price, day
    )
    return ChargesOut(
        brokerage=f"{ch.brokerage:.2f}",
        stt=f"{ch.stt:.2f}",
        exchange=f"{ch.exchange:.2f}",
        sebi=f"{ch.sebi:.2f}",
        stamp=f"{ch.stamp:.2f}",
        dp=f"{ch.dp:.2f}",
        gst=f"{ch.gst:.2f}",
        total=f"{ch.total:.2f}",
    )


@router.get("/api/paper/mtf/{symbol}", response_model=MtfInfoOut)
def mtf_info(symbol: str, found: Found, db: Db) -> MtfInfoOut:
    """Whether a stock can be bought with MTF, and at what leverage (for the order ticket)."""
    inst = instrument(db, symbol)
    row = db.get(MtfMargin, inst.token)
    if row is None:
        return MtfInfoOut(eligible=False, leverage=None, margin=None, day=None)
    lev = mtf.leverage(row.margin, rules.MTF_LEVERAGE.at(clock.ist_day(paper.now_ts())))
    return MtfInfoOut(
        eligible=True, leverage=f"{lev:.2f}", margin=str(row.margin), day=row.day.isoformat()
    )


@router.get("/api/paper/analysis", response_model=paper_analysis.AnalysisOut)
def portfolio_analysis(found: Found, db: Db) -> paper_analysis.AnalysisOut:
    """Delivery holdings analysis as of the previous trading day."""
    return paper_analysis.build(db, found[0].id, clock.ist_day(paper.now_ts()))


# ---------- after-market reconciliation (cron) ----------


class ReconcileOut(BaseModel):
    users: int
    synced: int
    skipped: int
    fills: int
    failed: int


@router.post(
    "/api/cron/paper-reconcile", response_model=ReconcileOut, dependencies=[Depends(require_cron)]
)
def reconcile(
    db: Annotated[Session, Depends(get_db)],
    angel: Annotated[AngelFactory, Depends(get_angel_factory)],
) -> ReconcileOut:
    """After the close: replay the day's 1-minute candles for every wallet, each with its own
    Angel session. Users without a session today are reconciled on their next login."""
    key = config_or_503(config.session_key)
    users = list(db.scalars(select(User).join(PaperAccount, PaperAccount.user_id == User.id)))
    out = ReconcileOut(users=len(users), synced=0, skipped=0, fills=0, failed=0)
    now = paper.now_ts()
    for user in users:
        session = sessions.latest_for_client(db, user.client_code)
        api_key = api_keys.for_user(user, key)
        if session is None or api_key is None:
            out.skipped += 1
            continue
        try:
            client = angel(api_key, sessions.angel_jwt(session, key))
            result = paper.sync(db, user.id, AngelPrices(client), now)
        except AngelError as exc:
            db.rollback()
            out.failed += 1
            log.warning("paper_reconcile_failed", extra={"user_id": user.id, "error": str(exc)})
            continue
        out.synced += 1
        out.fills += len(result.fills)
    log.info("paper_reconcile", extra=out.model_dump() | {"at": datetime.now().isoformat()})
    return out
