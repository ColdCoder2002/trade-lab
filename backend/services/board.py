"""Signal Board: nightly scan of the preload stocks for fresh strategy signals, and the weekly
"proven" record of every strategy on every stock. Stored candles only (no Angel calls)."""

import json
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from backend.analytics.backtest import metrics
from backend.analytics.backtest.settings import Settings, Sizing
from backend.analytics.scoring.score import FRESH_BARS, SCORE_VERSION, Hit, Proven, fresh_age, score
from backend.analytics.strategy import library, signals
from backend.analytics.strategy.schema import Strategy
from backend.db.models import (
    BoardDay,
    BoardRow,
    CandleSeries,
    DeliverySeries,
    Instrument,
    StrategyProven,
    utcnow,
)
from backend.services import backtests, candles, holidays, instruments, pattern_scan, series
from backend.services.backtests import to_candles, to_data
from backend.services.indices import BY_SYMBOL as INDEX_DEFS

LOOKBACK = 500  # daily candles read for today's signals (enough warm-up for SMA 200 / 52 weeks)
KEEP_DAYS = 90
PREFETCH = 8  # stocks whose daily candles are read in one query
PROVEN_CAPITAL = Decimal(1_000_000)  # large enough for one share of any stock


def board_strategies() -> list[Strategy]:
    return [s for s in library.defaults() if "1D" in s.timeframes and s.side == "long"]


def stock_tokens(db: Session) -> list[str]:
    """Preload stocks (index members), indices left out, in a stable order."""
    toks = instruments.preload_tokens(db)
    eq = set(
        db.scalars(
            select(Instrument.token).where(Instrument.token.in_(toks), Instrument.kind == "EQ")
        )
    )
    return [t for t in toks if t in eq]


# ---------- proven (weekly) ----------


def proven_for(token: str, bars: list[series.Bar], today: date) -> dict[str, list[object]]:
    p = backtests.from_bars(token, "1D", bars, "max", None, None, today)
    settings = Settings(capital=PROVEN_CAPITAL, sizing=Sizing(compounding=False))
    inside = p.candles[p.start : p.end]
    bh = metrics.buy_and_hold(inside, settings.capital, settings.profile, "CNC")
    out: dict[str, list[object]] = {}
    for s in board_strategies():
        st = backtests.simulate(p, s, settings, train_test=False).full.summary
        t = st.stats
        out[s.id] = [
            t.trades,
            float(t.win_rate_pct),
            None if t.profit_factor is None else float(t.profit_factor),
            float(st.return_pct),
            None if bh is None else float(bh.return_pct),
        ]
    return out


@dataclass(frozen=True)
class BatchResult:
    processed: int
    next_cursor: str | None
    done: bool
    remaining: int


def _after(tokens: list[str], cursor: str | None) -> list[str]:
    return [t for t in tokens if cursor is None or t > cursor]


def proven_batch(
    db: Session,
    cursor: str | None,
    budget_s: float,
    today: date,
    clock: Callable[[], float] = time.monotonic,
) -> BatchResult:
    start = clock()
    todo = _after(stock_tokens(db), cursor)
    done_n = 0
    last = cursor
    for token in todo:
        if done_n and clock() - start > budget_s:
            break
        bars = candles.load(db, token, "1d")
        last = token
        done_n += 1
        if not bars or len(bars) < backtests.MIN_BARS:
            continue
        row = db.get(StrategyProven, token) or StrategyProven(token=token)
        row.data = json.dumps(proven_for(token, bars, today), separators=(",", ":"))
        row.first_ts, row.last_ts, row.updated_at = bars[0].ts, bars[-1].ts, utcnow()
        db.merge(row)
        db.commit()
    remaining = len(todo) - done_n
    return BatchResult(done_n, last, remaining == 0, remaining)


def load_proven(db: Session, token: str) -> dict[str, Proven]:
    row = db.get(StrategyProven, token)
    if row is None:
        return {}
    out = {}
    for sid, (trades, win, pf, ret, bh) in json.loads(row.data).items():
        out[sid] = Proven(
            int(trades),
            float(win),
            None if pf is None else float(pf),
            float(ret),
            None if bh is None else float(bh),
        )
    return out


# ---------- nightly board ----------


def board_day(db: Session, today: date) -> date:
    """The date of the last stored Nifty 50 daily candle (the scan uses data up to that day)."""
    last = db.scalar(
        select(CandleSeries.last_ts).where(
            CandleSeries.token == INDEX_DEFS["NIFTY50"].token, CandleSeries.interval == "1d"
        )
    )
    return series.ist(last).date() if last is not None else today


@dataclass(frozen=True)
class SideResult:
    side: str
    hits: list[Hit]
    score: int


# exits of mean-reversion strategies mostly fire on strength (e.g. "close above SMA 5"):
# taking profit, not a sign of weakness, so they are not sell evidence
NOT_BEARISH = frozenset({"mean_reversion"})


def scan_bars(bars: list[series.Bar], proven: dict[str, Proven]) -> list[SideResult]:
    """Fresh entry (bull) and exit (bear) signals of every board strategy on the last candles;
    each side is scored net of the other. Sides that score 0 are left out."""
    data = to_data(to_candles(bars[-LOOKBACK:]))
    ev = signals.Evaluator(data)
    bull: list[Hit] = []
    bear: list[Hit] = []
    for s in board_strategies():
        entry = [v is True for v in ev.rule(s.entry)]
        if (age := fresh_age(entry, FRESH_BARS)) is not None:
            bull.append(Hit(s.id, s.category, age, proven.get(s.id)))
        if s.category in NOT_BEARISH:
            continue
        exit_ = [v is True for v in ev.rule(s.exit)]
        if (age := fresh_age(exit_, FRESH_BARS)) is not None:
            bear.append(Hit(s.id, s.category, age, proven.get(s.id)))
    out = [SideResult("bull", bull, score(bull, bear)), SideResult("bear", bear, score(bear, bull))]
    return [r for r in out if r.score > 0]


def _rows(
    day: date, token: str, bars: list[series.Bar], results: list[SideResult]
) -> list[BoardRow]:
    close = bars[-1].c
    prev = bars[-2].c if len(bars) > 1 else close
    change_bp = round((close - prev) * 10000 / prev) if prev else 0
    return [
        BoardRow(
            day=day,
            token=token,
            side=r.side,
            score=r.score,
            families=",".join(sorted({h.family for h in r.hits})),
            hits=json.dumps([[h.strategy_id, h.age] for h in sorted(r.hits, key=lambda h: h.age)]),
            close=close,
            change_bp=change_bp,
        )
        for r in results
    ]


def board_batch(
    db: Session,
    cursor: str | None,
    budget_s: float,
    today: date,
    clock: Callable[[], float] = time.monotonic,
) -> tuple[BatchResult, date]:
    start = clock()
    day = board_day(db, today)
    todo = _after(stock_tokens(db), cursor)
    meta = db.get(BoardDay, day)
    if meta is None or cursor is None:
        meta = db.merge(
            BoardDay(
                day=day, score_version=SCORE_VERSION, stocks=0, done=False, updated_at=utcnow()
            )
        )
    done_n = 0
    last = cursor
    market = pattern_scan.market_closes(db)
    week_done = holidays.closes_week(day)
    added = 0
    _keep: list[object] = []  # holds the prefetched rows (the session keeps weak refs)
    for i, token in enumerate(todo):
        if done_n and clock() - start > budget_s:
            break
        if i % PREFETCH == 0:  # one query per chunk instead of one per stock
            chunk = todo[i : i + PREFETCH]
            _keep = [
                *candles.prefetch(db, chunk, ("1d",)),
                *db.scalars(select(StrategyProven).where(StrategyProven.token.in_(chunk))),
                *db.scalars(select(DeliverySeries).where(DeliverySeries.token.in_(chunk))),
            ]
            # a stock not reached in this batch is rebuilt by the next one (same cursor)
            db.execute(delete(BoardRow).where(BoardRow.day == day, BoardRow.token.in_(chunk)))
        last = token
        done_n += 1
        bars = candles.load(db, token, "1d")
        if not bars or len(bars) < backtests.MIN_BARS or series.ist(bars[-1].ts).date() != day:
            continue  # too short, or not updated to the board day
        db.add_all(_rows(day, token, bars, scan_bars(bars, load_proven(db, token))))
        pattern_scan.save(db, day, token, bars, market)
        if week_done:
            pattern_scan.save_week(db, token, bars)
        added += 1  # counted here, written once below (no UPDATE per stock)
    meta.stocks += added
    remaining = len(todo) - done_n
    meta.done = remaining == 0
    meta.updated_at = utcnow()
    db.commit()
    return BatchResult(done_n, last, remaining == 0, remaining), day


def purge(db: Session, today: date, keep_days: int = KEEP_DAYS) -> int:
    cut = today - timedelta(days=keep_days)
    n = db.execute(delete(BoardRow).where(BoardRow.day < cut)).rowcount or 0  # type: ignore[attr-defined]
    pattern_scan.purge(db, cut)
    db.execute(delete(BoardDay).where(BoardDay.day < cut))
    db.commit()
    return int(n)


def latest_day(db: Session) -> date | None:
    return db.scalar(
        select(BoardDay.day).where(BoardDay.done.is_(True)).order_by(BoardDay.day.desc()).limit(1)
    )


def days(db: Session) -> list[date]:
    return list(
        db.scalars(
            select(BoardDay.day).where(BoardDay.done.is_(True)).order_by(BoardDay.day.desc())
        )
    )


def rows(db: Session, day: date, side: str) -> list[tuple[BoardRow, Instrument]]:
    found = db.execute(
        select(BoardRow, Instrument)
        .join(Instrument, Instrument.token == BoardRow.token)
        .where(BoardRow.day == day, BoardRow.side == side)
        .order_by(BoardRow.score.desc(), Instrument.symbol)
    )
    return [(r, i) for r, i in found]
