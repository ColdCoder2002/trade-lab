"""Live Nifty page: snapshot (polled every second), previous-session OI and 5m charts."""

import logging
import time
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Query
from pydantic import BaseModel

from backend.api.deps import Angel, Db, Found, angel_client, angel_errors, is_owner
from backend.core.errors import ApiError
from backend.fno import config as fno_config
from backend.fno.data import store
from backend.fno.live import charts, snapshot
from backend.fno.live import levels as live_levels
from backend.fno.live.chain import Level, Quote, Side, pct
from backend.fno.live.snapshot import NoContractsError, UnknownExpiryError
from backend.integrations.angel import Pacer

IST = ZoneInfo("Asia/Kolkata")
# Angel serves ~3 candle / OI calls a second per key; every chart request of one user
# (several open at once after a page load) takes turns on one pacer
CHART_GAP_S = 0.5  # 0.35 s still drew "access rate" refusals (each costs a 1 s wait)
_chart_pacers: dict[int, Pacer] = {}
log = logging.getLogger("trade_lab.fno")

router = APIRouter()


def _now() -> datetime:
    return datetime.now(IST)


def _underlying(key: str) -> fno_config.Underlying:
    u = fno_config.BY_KEY.get(key.upper())
    if u is None:
        raise ApiError(404, "unknown_underlying", "Only Nifty is available for now.")
    return u


# ---------- snapshot ----------


class PriceOut(BaseModel):
    ltp: Decimal
    prev: Decimal
    change: Decimal
    change_pct: Decimal | None


def _price(q: Quote) -> PriceOut:
    return PriceOut(ltp=q.ltp, prev=q.prev, change=q.ltp - q.prev, change_pct=pct(q.ltp, q.prev))


class FutureOut(PriceOut):
    token: str  # Angel NFO token, for live ticks in the browser
    symbol: str
    expiry: date
    basis: Decimal


class SideOut(BaseModel):
    token: str
    symbol: str
    ltp: Decimal
    prev: Decimal
    change_pct: Decimal | None
    oi: int
    volume: int
    bid: Decimal | None
    ask: Decimal | None
    iv: float | None
    delta: float | None
    gamma: float | None
    theta: float | None
    vega: float | None


def _side(s: Side | None) -> SideOut | None:
    return SideOut(**s.__dict__) if s else None


class RowOut(BaseModel):
    strike: Decimal
    ce: SideOut | None
    pe: SideOut | None


class ExpiryOut(BaseModel):
    date: date
    days: int
    monthly: bool


class LevelOut(BaseModel):
    price: Decimal
    qty: int
    orders: int


def _levels(xs: tuple[Level, ...]) -> list[LevelOut]:
    return [LevelOut(**x.__dict__) for x in xs]


class DepthOut(BaseModel):
    token: str
    buy: list[LevelOut]
    sell: list[LevelOut]


class LiveOut(BaseModel):
    underlying: str
    label: str
    index_token: str
    vix_token: str  # for live ticks in the browser
    rate: float  # yearly risk-free rate used for IV and Greeks
    time_ist: str
    spot: PriceOut
    future: FutureOut | None
    vix: PriceOut | None
    lot_size: int
    strike_step: Decimal | None
    expiries: list[ExpiryOut]
    expiry: date
    rows: list[RowOut]
    atm: Decimal | None
    pcr: Decimal | None
    max_pain: Decimal | None
    support: Decimal | None
    resistance: Decimal | None
    straddle: Decimal | None
    atm_iv: float | None
    depth: DepthOut | None
    timing: dict[str, int]  # where the time went (db, Angel, maths)


@router.get("/api/fno/live", response_model=LiveOut)
def live(
    found: Found,
    db: Db,
    angel: Angel,
    underlying: Annotated[str, Query(max_length=20)] = "NIFTY",
    expiry: date | None = None,
    around: Annotated[Decimal | None, Query(gt=0, lt=1_000_000)] = None,
    depth: Annotated[str | None, Query(max_length=20, pattern=r"^\d+$")] = None,
) -> LiveOut:
    """Index, futures, VIX and ATM +/- 10 strikes in one Angel call (the user's own session)."""
    user, session = found
    u = _underlying(underlying)
    now = _now()
    started = time.perf_counter()
    try:
        with angel_errors(user, "fno_live"):
            client = angel_client(angel, session)
            client.fail_fast()
            snap = snapshot.build(db, client, u, now, expiry, around, depth)
    except NoContractsError as exc:
        raise ApiError(503, "fno_not_ready", "F&O contracts are not loaded yet.") from exc
    except UnknownExpiryError as exc:
        raise ApiError(400, "unknown_expiry", "That expiry is not listed.") from exc
    s = snap.summary
    log.info(
        "fno_live",
        extra={
            "user_id": user.id,
            "total_ms": round((time.perf_counter() - started) * 1000),
            **snap.timing,
        },
    )
    depth_out = None
    if snap.depth and snap.depth_token:
        buy, sell = snap.depth
        depth_out = DepthOut(token=snap.depth_token, buy=_levels(buy), sell=_levels(sell))
    fut = None
    if snap.future:
        fq = snap.future.quote
        fut = FutureOut(
            **_price(fq).model_dump(),
            token=fq.token,
            symbol=snap.future.symbol,
            expiry=snap.future.expiry,
            basis=fq.ltp - snap.spot.ltp,
        )
    return LiveOut(
        underlying=u.key,
        label=u.label,
        index_token=u.index_token,
        vix_token=fno_config.VIX_TOKEN,
        rate=fno_config.RISK_FREE_RATE,
        time_ist=now.strftime("%H:%M:%S"),
        spot=_price(snap.spot),
        future=fut,
        vix=_price(snap.vix) if snap.vix else None,
        lot_size=snap.lot_size,
        strike_step=snap.strike_step,
        expiries=[ExpiryOut(date=e.day, days=e.days, monthly=e.monthly) for e in snap.expiries],
        expiry=snap.expiry,
        rows=[RowOut(strike=r.strike, ce=_side(r.ce), pe=_side(r.pe)) for r in snap.rows],
        atm=s.atm,
        pcr=s.pcr,
        max_pain=s.max_pain,
        support=s.support,
        resistance=s.resistance,
        straddle=s.straddle,
        atm_iv=s.atm_iv,
        depth=depth_out,
        timing=snap.timing,
    )


# ---------- open interest at the previous close ----------


class PrevOiOut(BaseModel):
    available: bool
    oi: dict[str, int]


@router.get("/api/fno/oi-prev", response_model=PrevOiOut)
def oi_prev(
    found: Found, db: Db, expiry: date, underlying: Annotated[str, Query(max_length=20)] = "NIFTY"
) -> PrevOiOut:
    """Previous-session OI from the owner's own recordings, so only the owner sees it
    (no user's Angel data reaches another user)."""
    user, _ = found
    u = _underlying(underlying)
    if not is_owner(user):
        return PrevOiOut(available=False, oi={})
    now = _now()
    start = int(datetime(now.year, now.month, now.day, 9, 15, tzinfo=IST).timestamp())
    tokens = [
        c.token
        for c in store.chain_contracts(db, u.key, expiry, min(expiry, now.date()))
        if c.expiry == expiry
    ]
    return PrevOiOut(available=True, oi=snapshot.previous_oi(db, tokens, start))


# ---------- 5m chart ----------


class BarOut(BaseModel):
    t: int
    o: Decimal
    h: Decimal
    l: Decimal  # noqa: E741
    c: Decimal
    v: int


class PointOut(BaseModel):
    t: int
    v: int


class GreekOut(BaseModel):
    t: int
    iv: float | None
    delta: float | None
    theta: float | None


class ChartOut(BaseModel):
    token: str
    kind: str
    candles: list[BarOut]
    oi: list[PointOut]
    greeks: list[GreekOut]


def _rupees(paise: int) -> Decimal:
    return Decimal(paise) / 100


@router.get("/api/fno/chart", response_model=ChartOut)
def chart(
    found: Found,
    db: Db,
    angel: Angel,
    contract: Annotated[str, Query(max_length=20, pattern=r"^\d+$")],
    underlying: Annotated[str, Query(max_length=20)] = "NIFTY",
) -> ChartOut:
    """Last 3 sessions of 5m candles (+ OI, IV, delta, theta for options), own session."""
    user, session = found
    u = _underlying(underlying)
    try:
        with angel_errors(user, "fno_chart"):
            client = angel_client(angel, session)
            client.pace_with(_chart_pacers.setdefault(user.id, Pacer(CHART_GAP_S)))
            ch = charts.build(db, client, u, contract, _now().date(), user=str(user.id))
    except charts.UnknownTokenError as exc:
        raise ApiError(404, "unknown_contract", "Unknown contract.") from exc
    return ChartOut(
        token=ch.token,
        kind=ch.kind,
        candles=[
            BarOut(t=b.ts, o=_rupees(b.o), h=_rupees(b.h), l=_rupees(b.low), c=_rupees(b.c), v=b.v)
            for b in ch.bars
        ],
        oi=[PointOut(t=t, v=v) for t, v in ch.oi],
        greeks=[GreekOut(t=g.ts, iv=g.iv, delta=g.delta, theta=g.theta) for g in ch.greeks],
    )


# ---------- levels ----------


class LevelPointOut(BaseModel):
    kind: str
    price: Decimal


class CprOut(BaseModel):
    width_pct: Decimal
    narrow: bool


class DayTypeOut(BaseModel):
    kind: str
    reasons: list[str]


class LevelsOut(BaseModel):
    session: date
    levels: list[LevelPointOut]
    cpr: CprOut | None
    day: DayTypeOut


@router.get("/api/fno/levels", response_model=LevelsOut)
def levels(
    found: Found,
    db: Db,
    angel: Angel,
    underlying: Annotated[str, Query(max_length=20)] = "NIFTY",
    vix: Annotated[Decimal | None, Query(gt=-100, lt=1000)] = None,
) -> LevelsOut:
    """Today's levels and day type from closed 5m candles (shared with the chart's cache).
    `vix` = India VIX change % today, which the page already has from /api/fno/live."""
    user, session = found
    u = _underlying(underlying)
    with angel_errors(user, "fno_levels"):
        client = angel_client(angel, session)
        client.pace_with(_chart_pacers.setdefault(user.id, Pacer(CHART_GAP_S)))
        out = live_levels.build(db, client, u, _now(), str(user.id), vix)
    return LevelsOut(
        session=out.session,
        levels=[LevelPointOut(kind=x.kind, price=x.price) for x in out.levels],
        cpr=CprOut(width_pct=out.cpr.width_pct, narrow=out.cpr.narrow) if out.cpr else None,
        day=DayTypeOut(kind=out.day.kind, reasons=list(out.day.reasons)),
    )
