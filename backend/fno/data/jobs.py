"""Daily F&O data job: what to record and running it within a time budget."""

import logging
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session, defer

from backend.db.models import FnoContract, FnoSeries
from backend.fno import config
from backend.fno.data import contracts as cx
from backend.fno.data import store
from backend.fno.data.store import Target
from backend.integrations.angel import AngelClient, AngelError, RateLimitedError, RejectedError
from backend.services import holidays, series

log = logging.getLogger("trade_lab.fno")


def base_targets(db: Session, today: date, last_closed: date) -> list[Target]:
    """Index + VIX history, and the near futures (their history exists only while live)."""
    out: list[Target] = []
    for u in config.UNDERLYINGS:
        out.append(Target(u.index_token, "NSE", "5m", u.history_from))
        out.append(Target(u.index_token, "NSE", "1m", u.history_from))
    out.append(Target(config.VIX_TOKEN, "NSE", "5m", config.VIX_FROM))
    out.append(Target(config.VIX_TOKEN, "NSE", "1d", config.VIX_FROM))
    back = store.days_before(today, config.FUTURES_BACK_DAYS)
    for u in config.UNDERLYINGS:
        futs = sorted(
            (c for c in store.contracts(db, u.key, today) if c.kind == "FUT"),
            key=lambda c: c.expiry,
        )
        for f in futs[: config.FUTURES_RECORDED]:
            out.append(Target(f.token, "NFO", "5m", back, with_oi=True))
            out.append(Target(f.token, "NFO", "1m", back))
    return out


def spot(db: Session, index_token: str) -> Decimal | None:
    bars = store.load(db, index_token, "5m")
    return Decimal(bars[-1].c) / 100 if bars else None


def option_targets(db: Session, today: date, last_closed: date) -> list[Target]:
    """ATM +/- 10 strikes (CE + PE) of the nearest expiry around the last close, plus every
    unexpired strike already being recorded (so a strike never loses days when Nifty moves).
    A strike new to the window starts a week before the last finished session, so missed runs
    are filled while the contract is live (never from today: a day without candles is an
    error)."""
    out: dict[str, Target] = {}
    recorded = store.recorded_tokens(db, "5m")
    back = store.days_before(last_closed, config.OPTION_BACK_DAYS)
    for u in config.UNDERLYINGS:
        live = store.contracts(db, u.key, today)
        price = spot(db, u.index_token)
        if price is not None:
            for ex in cx.option_expiries_to_record(live, today):
                for c in cx.options_around(live, ex, price, config.OPTION_STRIKES_EACH_SIDE):
                    out[c.token] = Target(c.token, "NFO", "5m", back, with_oi=True)
        for c in live:
            if c.kind != "FUT" and c.token in recorded and c.token not in out:
                out[c.token] = Target(c.token, "NFO", "5m", last_closed, with_oi=True)
    return list(out.values())


@dataclass
class RunResult:
    status: str = "ok"  # ok | partial | skipped
    reason: str | None = None
    done: bool = False
    synced: int = 0
    current: int = 0
    failed: list[str] = field(default_factory=list)


SESSION_CODES = {"AG8001", "AG8002", "AG8003"}
_NO_DATA = [defer(FnoSeries.data), defer(FnoSeries.oi)]


def run(
    db: Session, client: AngelClient, today: date, last_closed: date, deadline: float
) -> RunResult:
    """Bring every target up to date; call again until `done` (each call resumes)."""
    out = RunResult()
    for group in (base_targets, option_targets):
        for t in group(db, today, last_closed):
            # only filled_to is needed here: the series itself is read just when it is synced
            row = db.get(FnoSeries, (t.token, t.interval), options=_NO_DATA)
            if store.is_current(row, last_closed):
                out.current += 1
                continue
            try:
                if not store.sync(db, client, t, today, deadline):
                    out.status = "partial"
                    out.reason = "time_budget"
                    return out
                out.synced += 1
            except RateLimitedError:
                db.rollback()
                out.status, out.reason = "partial", "angel_busy"
                return out
            except RejectedError as exc:
                db.rollback()
                if str(exc) in SESSION_CODES:
                    return RunResult(status="skipped", reason="angel_session_expired")
                out.failed.append(f"{t.token}/{t.interval} {exc}")
                log.warning("fno_sync_rejected", extra={"token": t.token, "angel_code": str(exc)})
            except AngelError as exc:
                db.rollback()
                out.failed.append(f"{t.token}/{t.interval} {exc}")
                log.warning("fno_sync_failed", extra={"token": t.token, "error": str(exc)})
    out.done = True
    return out


# ---------- health ----------


@dataclass(frozen=True)
class SeriesHealth:
    name: str
    interval: str
    first: date | None
    last: date | None
    candles: int
    kb: float
    stale: bool


@dataclass(frozen=True)
class OptionsHealth:
    contracts: int
    days: int
    first: date | None
    last: date | None
    kb: float
    stale: bool


@dataclass(frozen=True)
class ContractsHealth:
    underlying: str
    count: int
    lot_size: int | None
    strike_step: Decimal | None
    futures: list[date]
    option_expiries: list[date]
    updated: date | None
    stale: bool


@dataclass(frozen=True)
class Health:
    series: list[SeriesHealth]
    options: OptionsHealth
    contracts: list[ContractsHealth]
    total_kb: float


def _day(ts: int | None) -> date | None:
    return series.ist(ts).date() if ts is not None else None


def futures_name(c: FnoContract) -> str:
    label = (
        config.BY_KEY[c.underlying].label.removesuffix(" 50")
        if c.underlying in config.BY_KEY
        else c.underlying
    )
    return f"{label} futures {c.expiry:%b %Y}"


def trading_days(first: date, last: date) -> int:
    n, d = 0, first
    while d <= last:
        n += holidays.is_trading_day(d)
        d += timedelta(days=1)
    return n


def _kb(row: FnoSeries) -> float:
    return (len(row.data) + len(row.oi or b"")) / 1024


def health(db: Session, today: date, last_closed: date) -> Health:
    rows = list(db.scalars(select(FnoSeries)))
    info = {c.token: c for c in db.scalars(select(FnoContract))}
    names = {u.index_token: u.label for u in config.UNDERLYINGS} | {config.VIX_TOKEN: "India VIX"}
    out: list[SeriesHealth] = []
    opt_rows: list[FnoSeries] = []
    for r in rows:
        c = info.get(r.token)
        if c is not None and c.kind != "FUT":
            opt_rows.append(r)
            continue
        running = c is None or c.expiry >= last_closed
        name = names.get(r.token) or (futures_name(c) if c else r.token)
        out.append(
            SeriesHealth(
                name=name,
                interval=r.interval,
                first=_day(r.first_ts),
                last=_day(r.last_ts),
                candles=r.count,
                kb=round(_kb(r), 1),
                stale=running and r.filled_to < last_closed,
            )
        )
    order = {"1d": 0, "5m": 1, "1m": 2}
    out.sort(key=lambda s: (s.name not in names.values(), s.name, order.get(s.interval, 9)))
    firsts = [d for r in opt_rows if (d := _day(r.first_ts))]
    lasts = [d for r in opt_rows if (d := _day(r.last_ts))]
    first, last = (min(firsts), max(lasts)) if firsts and lasts else (None, None)
    options = OptionsHealth(
        contracts=len(opt_rows),
        days=trading_days(first, last) if first and last else 0,
        first=first,
        last=last,
        kb=round(sum(_kb(r) for r in opt_rows), 1),
        stale=last is None or last < last_closed,
    )
    chains: list[ContractsHealth] = []
    for u in config.UNDERLYINGS:
        live = store.contracts(db, u.key, today)
        futs = sorted(c.expiry for c in live if c.kind == "FUT")
        near = min((c for c in live if c.kind == "FUT"), key=lambda c: c.expiry, default=None)
        stamps = [info[c.token].updated_at for c in live if c.token in info]
        updated = max(stamps).date() if stamps else None
        chains.append(
            ContractsHealth(
                underlying=u.label,
                count=len(live),
                lot_size=near.lot_size if near else None,
                strike_step=cx.strike_step([c.strike for c in live if c.strike is not None]),
                futures=futs,
                option_expiries=cx.expiries([c for c in live if c.kind != "FUT"], None, today)[:4],
                updated=updated,
                stale=updated is None or updated < last_closed,
            )
        )
    total = sum(_kb(r) for r in rows)
    return Health(out, options, chains, round(total, 1))
