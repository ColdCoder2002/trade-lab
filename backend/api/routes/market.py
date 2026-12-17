"""Market data API: search, instruments, indices, candles (all timeframes), delivery, quotes,
overview."""

import logging
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from typing import Annotated, Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from backend.api.deps import Angel, Db, Found, angel_client, angel_errors, instrument, is_owner
from backend.core.errors import ApiError
from backend.db.models import Instrument
from backend.integrations.angel import (
    QUOTE_BATCH,
    AngelClient,
    AngelError,
)
from backend.services import (
    candles,
    delivery,
    holidays,
    index_history,
    instruments,
    movers,
    series,
    weights,
)
from backend.services.indices import BY_SYMBOL as INDEX_DEFS
from backend.services.indices import INDICES
from backend.services.series import Bar

log = logging.getLogger("trade_lab.market")
IST = ZoneInfo("Asia/Kolkata")

router = APIRouter(prefix="/api")

Interval = Literal["5m", "15m", "1h", "2h", "4h", "1d", "1w", "1mo"]
Range = Literal["1d", "1w", "1m", "3m", "6m", "1y", "3y", "5y", "all"]
RANGE_DAYS: dict[str, int] = {
    "1w": 7,
    "1m": 31,
    "3m": 92,
    "6m": 183,
    "1y": 366,
    "3y": 3 * 366,
    "5y": 5 * 366 + 7,
}
BASE: dict[str, str] = {
    "15m": "15m",
    "1h": "1h",
    "2h": "1h",
    "4h": "1h",
    "1d": "1d",
    "1w": "1d",
    "1mo": "1d",
}


class InstrumentOut(BaseModel):
    symbol: str
    name: str
    kind: str
    industry: str


def _inst_out(i: Instrument) -> InstrumentOut:
    return InstrumentOut(symbol=i.symbol, name=i.name, kind=i.kind, industry=i.industry)


@router.get("/search", response_model=list[InstrumentOut])
def search(q: Annotated[str, Query(max_length=40)], _: Found, db: Db) -> list[InstrumentOut]:
    return [_inst_out(i) for i in instruments.search(db, q)]


class InstrumentDetail(InstrumentOut):
    indices: list[str]
    cached: bool


@router.get("/instruments/{symbol}", response_model=InstrumentDetail)
def instrument_detail(symbol: str, _: Found, db: Db) -> InstrumentDetail:
    inst = instrument(db, symbol)
    return InstrumentDetail(
        **_inst_out(inst).model_dump(),
        indices=instruments.memberships(db, inst.token),
        cached=candles.has_series(db, inst.token, "1d"),
    )


class IndexOut(BaseModel):
    symbol: str
    name: str
    kind: str
    members: int


@router.get("/indices", response_model=list[IndexOut])
def list_indices(_: Found, db: Db) -> list[IndexOut]:
    known = instruments.by_tokens(db, (i.token for i in INDICES))
    counts = instruments.member_counts(db)
    return [
        IndexOut(symbol=i.symbol, name=i.name, kind=i.kind, members=counts.get(i.symbol, 0))
        for i in INDICES
        if i.token in known
    ]


@router.get("/indices/{symbol}/members", response_model=list[InstrumentOut])
def index_members(symbol: str, _: Found, db: Db) -> list[InstrumentOut]:
    if symbol.upper() not in INDEX_DEFS:
        raise ApiError(404, "unknown_index", f"Unknown index: {symbol[:20]}")
    return [_inst_out(i) for i in instruments.members(db, symbol.upper())]


class MembersAtOut(BaseModel):
    dated: bool  # True: the list as published on `as_of`; False: today's list
    as_of: str | None
    recorded_since: str | None  # first dated list kept for this index
    symbols: list[str]


@router.get("/indices/{symbol}/members-at", response_model=MembersAtOut)
def index_members_at(symbol: str, day: date, _: Found, db: Db) -> MembersAtOut:
    """Members on a past day when a dated list exists, else today's members."""
    idx = symbol.upper()
    if idx not in INDEX_DEFS:
        raise ApiError(404, "unknown_index", f"Unknown index: {symbol[:20]}")
    since = index_history.recorded_since(db, idx)
    found = index_history.members_at(db, idx, day)
    if found is not None:
        as_of, symbols = found
        return MembersAtOut(
            dated=True,
            as_of=as_of.isoformat(),
            recorded_since=since.isoformat() if since else None,
            symbols=symbols,
        )
    today = [i.symbol for i in instruments.members(db, idx) if i.kind == "EQ"]
    return MembersAtOut(
        dated=False, as_of=None, recorded_since=since.isoformat() if since else None, symbols=today
    )


# ---------- candles ----------


class CandleOut(BaseModel):
    t: int  # epoch seconds of the candle start
    o: str
    h: str
    l: str  # noqa: E741
    c: str
    v: int


class CandlesOut(BaseModel):
    symbol: str
    name: str
    interval: str
    range: str
    candles: list[CandleOut]


FIVE_M_SESSIONS = 5  # 5m charts other than the 1D view


def session_day(now: datetime) -> date:
    """The day a 1D view shows: today once its session has opened, else the last session."""
    today = now.date()
    opened = now.hour * 60 + now.minute >= series.SESSION_START_MIN
    if holidays.is_trading_day(today) and opened:
        return today
    return holidays.previous_trading_day(today)


def _today_live(client: AngelClient, inst: Instrument, base: str, now: datetime) -> list[Bar]:
    """Today's intraday bars while the session runs (the nightly job stores them later)."""
    today = now.date()
    if base == "1d" or not holidays.is_trading_day(today):
        return []
    if now.hour * 60 + now.minute < series.SESSION_START_MIN:
        return []
    return candles.fetch(client, "NSE", inst.token, candles.STORED[base], today, today)


def _shape(bars: list[Bar], interval: str) -> list[Bar]:
    if interval == "2h":
        return series.intraday(bars, 120)
    if interval == "4h":
        return series.intraday(bars, 240)
    if interval == "1w":
        return series.weekly(bars)
    if interval == "1mo":
        return series.monthly(bars)
    return bars


@router.get("/candles", response_model=CandlesOut)
def get_candles(
    symbol: Annotated[str, Query(max_length=40)],
    found: Found,
    db: Db,
    angel: Angel,
    interval: Interval = "1d",
    range: Range = "5y",
) -> CandlesOut:
    user, session = found
    inst = instrument(db, symbol)
    now = datetime.now(IST)

    if interval == "5m" or range == "1d":
        # 5m candles, fetched live: the current (or last) session for the 1D view,
        # the last FIVE_M_SESSIONS sessions otherwise
        day = session_day(now)
        first = day
        back = 0 if range == "1d" else FIVE_M_SESSIONS - 1
        while back:  # `range` is the query parameter here
            first = holidays.previous_trading_day(first)
            back -= 1
        with angel_errors(user, "candles"):
            live = candles.fetch(
                angel_client(angel, session), "NSE", inst.token, candles.LIVE_5M, first, day
            )
        keep = [b for b in live if first <= series.ist(b.ts).date() <= day]
        return _candles_out(inst, "5m", "1d" if range == "1d" else range, keep)

    base = BASE[interval]
    with angel_errors(user, "candles"):
        clients: list[AngelClient] = []

        def client() -> AngelClient:
            if not clients:
                clients.append(angel_client(angel, session))
            return clients[0]

        if is_owner(user):
            bars, filled = candles.stored_or_fill(db, client, inst.token, base, now.date())
            if filled:
                log.info("on_demand_fill", extra={"user_id": user.id, "symbol": inst.symbol})
        else:
            # other users see only data from their own Angel account, never the owner's cache
            days = RANGE_DAYS.get(range, candles.STORED[base].keep_days)
            bars = candles.fetch_recent(client(), inst.token, base, now.date(), days)
        if base != "1d" and (not bars or series.ist(bars[-1].ts).date() < now.date()):
            bars = series.merge(bars, _today_live(client(), inst, base, now))

    if range != "all":
        bars = series.since(bars, series.days_ago_ts(now, RANGE_DAYS[range]))
    return _candles_out(inst, interval, range, _shape(bars, interval))


def _candles_out(inst: Instrument, interval: str, rng: str, bars: list[Bar]) -> CandlesOut:
    p = series.paise_str
    return CandlesOut(
        symbol=inst.symbol,
        name=inst.name,
        interval=interval,
        range=rng,
        candles=[CandleOut(t=b.ts, o=p(b.o), h=p(b.h), l=p(b.low), c=p(b.c), v=b.v) for b in bars],
    )


# ---------- quotes ----------


class QuoteOut(BaseModel):
    symbol: str
    name: str
    kind: str
    token: str  # Angel token on NSE, for live ticks from the relay
    ltp: str
    open: str
    high: str
    low: str
    prev_close: str
    change: str
    change_pct: str


class QuotesOut(BaseModel):
    quotes: list[QuoteOut]
    time_ist: str


def _dec(value: object) -> Decimal:
    try:
        return Decimal(str(value))
    except InvalidOperation as exc:
        raise AngelError("bad number in quote") from exc


def fetch_quotes(client: AngelClient, insts: list[Instrument]) -> list[QuoteOut]:
    """Quotes in the order given, 50 instruments per Angel call."""
    by_token = {i.token: i for i in insts}
    tokens = list(by_token)
    out: dict[str, QuoteOut] = {}
    for start in range(0, len(tokens), QUOTE_BATCH):
        for q in client.quotes_ohlc("NSE", tokens[start : start + QUOTE_BATCH]):
            inst = by_token.get(str(q.get("symbolToken", "")))
            if inst is None:
                continue
            ltp, prev = _dec(q.get("ltp")), _dec(q.get("close"))
            change = ltp - prev
            pct = (change / prev * 100).quantize(Decimal("0.01")) if prev else Decimal("0.00")
            out[inst.token] = QuoteOut(
                symbol=inst.symbol,
                name=inst.name,
                kind=inst.kind,
                token=inst.token,
                ltp=str(ltp),
                open=str(_dec(q.get("open"))),
                high=str(_dec(q.get("high"))),
                low=str(_dec(q.get("low"))),
                prev_close=str(prev),
                change=str(change),
                change_pct=str(pct),
            )
    return [out[t] for t in tokens if t in out]


def _now_str() -> str:
    return datetime.now(IST).isoformat(timespec="seconds")


class DeliveryOut(BaseModel):
    """NSE delivery figures, oldest first: day, delivered shares, delivered % of traded."""

    days: list[date]
    qty: list[int]
    pct: list[float]


@router.get("/delivery", response_model=DeliveryOut)
def delivery_series(symbol: str, found: Found, db: Db) -> DeliveryOut:
    """A stock's daily delivery figures (empty for indices and stocks without NSE data)."""
    pts = delivery.load(db, instrument(db, symbol).token)
    return DeliveryOut(
        days=[x.day for x in pts], qty=[x.qty for x in pts], pct=[x.pct_bp / 100 for x in pts]
    )


@router.get("/quotes", response_model=QuotesOut)
def get_quotes(
    symbols: Annotated[str, Query(max_length=2000)], found: Found, db: Db, angel: Angel
) -> QuotesOut:
    user, session = found
    wanted = list(dict.fromkeys(s.strip().upper() for s in symbols.split(",") if s.strip()))
    if not wanted or len(wanted) > 2 * QUOTE_BATCH:
        raise ApiError(422, "invalid_input", f"Ask for 1 to {2 * QUOTE_BATCH} symbols.")
    insts = [i for s in wanted if (i := instruments.by_symbol(db, s)) is not None]
    quotes: list[QuoteOut] = []
    if insts:
        with angel_errors(user, "quote"):
            quotes = fetch_quotes(angel_client(angel, session), insts)
    return QuotesOut(quotes=quotes, time_ist=_now_str())


class HeatCell(BaseModel):
    symbol: str
    name: str
    industry: str
    token: str  # Angel token on NSE, for live ticks
    ltp: str
    prev_close: str
    change_pct: str
    weight: float  # % of the index
    approx: bool  # weight estimated (not published by NSE)


class OverviewOut(BaseModel):
    indices: list[QuoteOut]
    gainers: list[QuoteOut]
    losers: list[QuoteOut]
    heatmap: list[HeatCell]
    weights_as_of: date | None
    weights_source: str
    time_ist: str


@router.get("/market/overview", response_model=OverviewOut)
def overview(found: Found, db: Db, angel: Angel) -> OverviewOut:
    """Indices + Nifty 50 movers in two Angel calls."""
    user, session = found
    idx = instruments.by_tokens(db, (i.token for i in INDICES))
    index_insts = [idx[i.token] for i in INDICES if i.token in idx]
    nifty = instruments.members(db, "NIFTY50")
    index_quotes: list[QuoteOut] = []
    stock_quotes: list[QuoteOut] = []
    if index_insts or nifty:
        with angel_errors(user, "overview"):
            client = angel_client(angel, session)
            index_quotes = fetch_quotes(client, index_insts) if index_insts else []
            stock_quotes = fetch_quotes(client, nifty) if nifty else []
    ranked = sorted(stock_quotes, key=lambda q: Decimal(q.change_pct), reverse=True)
    snap = weights.SNAPSHOTS.get("NIFTY50")
    return OverviewOut(
        indices=index_quotes,
        gainers=[q for q in ranked if Decimal(q.change_pct) > 0][:5],
        losers=[q for q in reversed(ranked) if Decimal(q.change_pct) < 0][:5],
        heatmap=heat_cells(db, "NIFTY50", nifty, stock_quotes),
        weights_as_of=snap.as_of if snap else None,
        weights_source=snap.source if snap else "equal weights",
        time_ist=_now_str(),
    )


def heat_cells(
    db: Session, index: str, members: list[Instrument], quotes: list[QuoteOut]
) -> list[HeatCell]:
    snap = weights.SNAPSHOTS.get(index)
    by_sym = {q.symbol: q for q in quotes}
    insts = [m for m in members if m.symbol in by_sym]
    closes: dict[str, float] = {}
    if snap:
        got = candles.closes_on(db, [m.token for m in insts], snap.as_of)
        for m in insts:
            c = got.get(m.token)
            if c:
                closes[m.symbol] = c / 100
    ltp = {s: float(q.ltp) for s, q in by_sym.items()}
    live = weights.live_weights(index, [m.symbol for m in insts], ltp, closes)
    info = {m.symbol: m for m in insts}
    cells = [
        HeatCell(
            symbol=w.symbol,
            name=info[w.symbol].name,
            industry=info[w.symbol].industry,
            token=by_sym[w.symbol].token,
            ltp=by_sym[w.symbol].ltp,
            prev_close=by_sym[w.symbol].prev_close,
            change_pct=by_sym[w.symbol].change_pct,
            weight=round(w.weight, 3),
            approx=w.approx,
        )
        for w in live
    ]
    return sorted(cells, key=lambda c: c.weight, reverse=True)


class HeatmapOut(BaseModel):
    index: str
    cells: list[HeatCell]
    weights_as_of: date | None
    weights_source: str
    time_ist: str


@router.get("/indices/{symbol}/heatmap", response_model=HeatmapOut)
def index_heatmap(symbol: str, found: Found, db: Db, angel: Angel) -> HeatmapOut:
    """Members sized by index weight (up to 100 members = two Angel calls)."""
    user, session = found
    sym = symbol.upper()
    if sym not in INDEX_DEFS:
        raise ApiError(404, "unknown_index", f"Unknown index: {symbol[:20]}")
    members = instruments.members(db, sym)
    if len(members) > 2 * QUOTE_BATCH:
        raise ApiError(
            422, "too_many_members", "Heatmap is available for indices up to 100 stocks."
        )
    quotes: list[QuoteOut] = []
    if members:
        with angel_errors(user, "heatmap"):
            quotes = fetch_quotes(angel_client(angel, session), members)
    snap = weights.SNAPSHOTS.get(sym)
    return HeatmapOut(
        index=sym,
        cells=heat_cells(db, sym, members, quotes),
        weights_as_of=snap.as_of if snap else None,
        weights_source=snap.source if snap else "equal weights (NSE does not publish them)",
        time_ist=_now_str(),
    )


class MoverOut(BaseModel):
    symbol: str
    name: str
    industry: str
    token: str  # Angel token on NSE, for live ticks
    ltp: str
    prev_close: str
    change: str
    change_pct: str
    volume: int
    high52: str | None
    low52: str | None


class MoversOut(BaseModel):
    universe: str
    rows: list[MoverOut]  # every member, A-Z; the page sorts
    time_ist: str


@router.get("/market/movers", response_model=MoversOut)
def market_movers(universe: movers.Universe, found: Found, db: Db, angel: Angel) -> MoversOut:
    """Live quotes (with volume and 52-week range) for a whole universe: large / mid / small
    caps, Nifty 100 or Nifty 500."""
    user, session = found
    insts = movers.members(db, universe)
    rows: list[movers.Row] = []
    if insts:
        with angel_errors(user, "movers"):
            rows = movers.quotes(angel_client(angel, session), insts)
    return MoversOut(
        universe=universe,
        rows=[
            MoverOut(
                symbol=r.symbol,
                name=r.name,
                industry=r.industry,
                token=r.token,
                ltp=str(r.ltp),
                prev_close=str(r.prev_close),
                change=str(r.change),
                change_pct=str(r.change_pct),
                volume=r.volume,
                high52=None if r.high52 is None else str(r.high52),
                low52=None if r.low52 is None else str(r.low52),
            )
            for r in rows
        ],
        time_ist=_now_str(),
    )
