"""One live snapshot of the Nifty page: index, futures, VIX and the option chain, read with
a single Angel quote call (the caller's own session)."""

import time
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy.orm import Session

from backend.fno import config
from backend.fno.config import Underlying
from backend.fno.data import contracts as cx
from backend.fno.data import store
from backend.fno.data.contracts import Contract
from backend.fno.live import chain
from backend.fno.live.chain import Expiry, Level, Quote, Row, Summary
from backend.integrations.angel import AngelClient, AngelError


class NoContractsError(Exception):
    """The daily scrip master has not been loaded yet."""


class UnknownExpiryError(Exception):
    pass


@dataclass(frozen=True)
class Future:
    symbol: str
    expiry: date
    quote: Quote


@dataclass(frozen=True)
class Snapshot:
    underlying: Underlying
    spot: Quote
    vix: Quote | None
    future: Future | None
    lot_size: int
    strike_step: Decimal | None
    expiries: list[Expiry]
    expiry: date
    rows: list[Row]
    summary: Summary
    depth_token: str | None
    depth: tuple[tuple[Level, ...], tuple[Level, ...]] | None
    timing: dict[str, int]


def _center(db: Session, u: Underlying, strikes: list[Decimal]) -> Decimal:
    """Where to centre the strikes before the first live price: the last stored close."""
    bars = store.load(db, u.index_token, "1d")
    if bars:
        return Decimal(bars[-1].c) / 100
    return strikes[len(strikes) // 2] if strikes else Decimal(0)


def build(
    db: Session,
    client: AngelClient,
    u: Underlying,
    now: datetime,
    expiry: date | None = None,
    around: Decimal | None = None,
    depth_token: str | None = None,
) -> Snapshot:
    t0 = time.perf_counter()
    today = now.date()
    exps = chain.expiry_list(store.option_expiries(db, u.key, today), today)
    if not exps:
        raise NoContractsError
    if expiry is None:
        expiry = exps[0].day
    elif expiry not in {e.day for e in exps}:
        raise UnknownExpiryError
    contracts = store.chain_contracts(db, u.key, expiry, today)
    listed = [c for c in contracts if c.kind != "FUT" and c.expiry == expiry and c.strike]
    strikes = sorted({c.strike for c in listed if c.strike is not None})
    center = around if around and around > 0 else _center(db, u, strikes)
    options = cx.options_around(contracts, expiry, center, config.LIVE_STRIKES_EACH_SIDE)
    fut = chain.near_future(contracts, today)

    nse = [u.index_token, config.VIX_TOKEN]
    nfo = ([fut.token] if fut else []) + [c.token for c in options]
    quotes: dict[tuple[str, str], Quote] = {}
    t1 = time.perf_counter()
    fetched = client.quotes_full_multi({"NSE": nse, "NFO": nfo})
    t2 = time.perf_counter()
    for raw in fetched:
        q = chain.parse_quote(raw)
        quotes[(str(raw.get("exchange", "")), q.token)] = q
    spot = quotes.get(("NSE", u.index_token))
    if spot is None or spot.ltp <= 0:
        raise AngelError("no index quote")

    nfo_quotes = {t: q for (ex, t), q in quotes.items() if ex == "NFO"}
    rs = chain.rows(options, nfo_quotes, spot.ltp, now, config.RISK_FREE_RATE)
    fq = nfo_quotes.get(fut.token) if fut else None
    focus = nfo_quotes.get(depth_token) if depth_token else None
    return Snapshot(
        underlying=u,
        spot=spot,
        vix=quotes.get(("NSE", config.VIX_TOKEN)),
        future=Future(fut.symbol, fut.expiry, fq) if fut and fq else None,
        lot_size=_lot(listed, fut),
        strike_step=cx.strike_step(strikes),
        expiries=exps,
        expiry=expiry,
        rows=rs,
        summary=chain.summarize(rs, spot.ltp),
        depth_token=depth_token if focus else None,
        depth=(focus.buy, focus.sell) if focus else None,
        timing={
            "db_ms": round((t1 - t0) * 1000),
            "angel_ms": round((t2 - t1) * 1000),
            "calc_ms": round((time.perf_counter() - t2) * 1000),
        },
    )


def _lot(listed: list[Contract], fut: Contract | None) -> int:
    if listed:
        return listed[0].lot_size
    return fut.lot_size if fut else 0


def previous_oi(db: Session, tokens: list[str], session_start: int) -> dict[str, int]:
    """Each recorded contract's open interest at the end of the previous session."""
    out: dict[str, int] = {}
    for token, oi in store.load_oi_many(db, tokens, "5m").items():
        before = [v for ts, v in oi if ts < session_start]
        if before:
            out[token] = before[-1]
    return out
