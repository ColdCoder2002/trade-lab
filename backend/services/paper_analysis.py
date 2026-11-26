"""Portfolio analysis (Groww style) of delivery paper holdings, as of the previous trading day."""

from bisect import bisect_right
from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.analytics.tax.compute import fy_label, fy_start
from backend.db.models import Instrument, PaperFill
from backend.paper import analysis, clock
from backend.services import candles, journal, paper, series
from backend.services.indices import BY_SYMBOL

ZERO = Decimal(0)
NIFTY = BY_SYMBOL["NIFTY50"].token
XIRR_MIN_DAYS = 30  # below this an annual rate is misleading; show the simple return
INTRADAY_DAYS = 5
SECTOR_SLOTS = 4  # biggest sectors shown by name, the rest as "Others"
CAP_NAMES = {"large": "Large cap", "mid": "Mid cap", "small": "Small cap"}


class PointOut(BaseModel):
    day: str
    invested: str
    value: str


class ReturnOut(BaseModel):
    xirr: str | None  # % a year, once the first buy is XIRR_MIN_DAYS old
    absolute: str | None  # simple % return of the same cash flows


class StockOut(BaseModel):
    symbol: str
    name: str
    qty: int
    value: str
    invested: str
    pct: str  # share of the portfolio's current value, like the group's pct


class GroupOut(BaseModel):
    name: str
    stocks: int
    value: str
    invested: str
    pct: str  # share of current value
    items: list[StockOut] = []  # the stocks in this group, biggest first


class TickOut(BaseModel):
    ts: int
    invested: str
    value: str


class HarvestOut(BaseModel):
    symbol: str
    name: str
    qty: int
    short_loss: str
    long_loss: str


class AnalysisOut(BaseModel):
    as_of: str | None
    value: str
    invested: str
    pnl: str
    pnl_pct: str
    points: list[PointOut]
    intraday: list[TickOut]  # 15-minute values over the last INTRADAY_DAYS sessions (1D / 1W)
    days: int  # since the first delivery buy
    portfolio: ReturnOut
    nifty: ReturnOut
    market_cap: list[GroupOut]
    sectors: list[GroupOut]
    assets: list[GroupOut]
    fy: str
    stcg: str
    ltcg: str
    harvest: list[HarvestOut]
    saving: str


def previous_trading_day(today: date) -> date:
    d = today - timedelta(days=1)
    while not clock.trading_days(d, d):
        d -= timedelta(days=1)
    return d


class _Closes:
    """Daily closes per token, carrying the last close over days without a candle."""

    def __init__(self, db: Session) -> None:
        self.db = db
        self.cache: dict[str, tuple[list[date], list[Decimal]]] = {}

    def _load(self, token: str) -> tuple[list[date], list[Decimal]]:
        if token not in self.cache:
            bars = candles.load(self.db, token, "1d") or []
            self.cache[token] = (
                [series.ist(b.ts).date() for b in bars],
                [Decimal(b.c).scaleb(-2) for b in bars],
            )
        return self.cache[token]

    def __call__(self, token: str, day: date) -> Decimal | None:
        days, closes = self._load(token)
        i = bisect_right(days, day)
        return closes[i - 1] if i else None


class _Minutes:
    """Stored 15-minute closes of one session (empty when the stock has no 15m candles)."""

    def __init__(self, db: Session) -> None:
        self.db = db
        self.cache: dict[str, list[tuple[int, Decimal]]] = {}

    def __call__(self, token: str, day: date) -> list[tuple[int, Decimal]]:
        if token not in self.cache:
            bars = candles.load(self.db, token, "15m") or []
            self.cache[token] = [(b.ts, Decimal(b.c).scaleb(-2)) for b in bars]
        return [(ts, c) for ts, c in self.cache[token] if series.ist(ts).date() == day]


def _pct(part: Decimal, whole: Decimal) -> str:
    return str(analysis.rs(part * 100 / whole)) if whole else "0.00"


def _groups(
    rows: dict[str, tuple[Decimal, Decimal]],
    key: dict[str, str],
    total: Decimal,
    stocks: dict[str, StockOut],
    order: list[str] | None = None,
) -> list[GroupOut]:
    agg: dict[str, list[Decimal]] = defaultdict(lambda: [ZERO, ZERO, ZERO])
    for token, (value, invested) in rows.items():
        g = agg[key[token]]
        g[0] += value
        g[1] += invested
        g[2] += 1
    names = order or sorted(agg, key=lambda n: -agg[n][0])
    return [
        GroupOut(
            name=n,
            stocks=int(agg[n][2]),
            value=str(analysis.rs(agg[n][0])),
            invested=str(analysis.rs(agg[n][1])),
            pct=_pct(agg[n][0], total),
            items=sorted((stocks[t] for t in rows if key[t] == n), key=lambda x: -Decimal(x.value)),
        )
        for n in names
        if n in agg
    ]


def _returns(cash: list[tuple[date, Decimal]], days: int) -> ReturnOut:
    x = analysis.xirr(cash) if days >= XIRR_MIN_DAYS else None
    a = analysis.absolute_pct(cash)
    return ReturnOut(
        xirr=str(x) if x is not None else None, absolute=str(a) if a is not None else None
    )


def build(db: Session, user_id: int, today: date) -> AnalysisOut:
    as_of = previous_trading_day(today)
    rows = [
        f
        for f in db.scalars(
            select(PaperFill)
            .where(PaperFill.user_id == user_id, PaperFill.product == "CNC", PaperFill.day <= as_of)
            .order_by(PaperFill.ts, PaperFill.id)
        )
    ]
    flows = [analysis.Flow(f.day, f.token, f.side, f.qty, f.price, f.charges) for f in rows]
    close = _Closes(db)
    acc = paper.account(db, user_id)
    cash_now = paper.build_book(db, user_id, acc.opening, today).cash
    fy = fy_label(fy_start(today))
    if not flows:
        return AnalysisOut(
            as_of=None,
            value="0.00",
            invested="0.00",
            pnl="0.00",
            pnl_pct="0.00",
            points=[],
            days=0,
            portfolio=ReturnOut(xirr=None, absolute=None),
            nifty=ReturnOut(xirr=None, absolute=None),
            market_cap=[],
            sectors=[],
            assets=[
                GroupOut(
                    name="Cash",
                    stocks=0,
                    value=str(analysis.rs(cash_now)),
                    invested=str(analysis.rs(cash_now)),
                    pct="100.00",
                )
            ],
            intraday=[],
            fy=fy,
            stcg="0.00",
            ltcg="0.00",
            harvest=[],
            saving="0.00",
        )

    first = flows[0].day
    days = [d.day for d in clock.trading_days(first, as_of)]
    r = analysis.replay(flows, days, close)
    last = r.points[-1] if r.points else analysis.Point(as_of, ZERO, ZERO)
    held: dict[str, tuple[Decimal, Decimal]] = {}
    for token, book in r.lots.items():
        px = close(token, as_of)
        qty = sum(lot.qty for lot in book)
        cost = sum((lot.price * lot.qty for lot in book), ZERO)
        held[token] = ((px * qty) if px is not None else cost, cost)

    span = (as_of - first).days
    cash = [(f.day, f.cash) for f in flows] + [(as_of, last.value)]
    bench = analysis.mirror(flows, lambda d: close(NIFTY, d), as_of)

    insts = {
        i.token: i
        for i in db.scalars(
            select(Instrument).where(Instrument.token.in_(set(held) | {f.token for f in flows}))
        )
    }
    stocks = {
        t: StockOut(
            symbol=insts[t].symbol if t in insts else t,
            name=insts[t].name if t in insts else "",
            qty=sum(lot.qty for lot in r.lots[t]),
            value=str(analysis.rs(v)),
            invested=str(analysis.rs(c)),
            pct=_pct(v, last.value),
        )
        for t, (v, c) in held.items()
    }
    cap = {t: CAP_NAMES[journal.context(db, t).cap] for t in held}
    industry = {
        t: (insts[t].industry if t in insts and insts[t].industry else "Others") for t in held
    }
    by_value = sorted(
        {industry[t] for t in held} - {"Others"},
        key=lambda n: -sum(v for tk, (v, _) in held.items() if industry[tk] == n),
    )
    keep = set(by_value[:SECTOR_SLOTS])
    sector = {t: industry[t] if industry[t] in keep else "Others" for t in held}
    sector_order = [*by_value[:SECTOR_SLOTS], "Others"]

    total = last.value
    stocks_total = total + cash_now
    assets = [
        GroupOut(
            name="Stocks",
            stocks=len(held),
            value=str(last.value),
            invested=str(last.invested),
            pct=_pct(total, stocks_total),
        ),
        GroupOut(
            name="Cash",
            stocks=0,
            value=str(analysis.rs(cash_now)),
            invested=str(analysis.rs(cash_now)),
            pct=_pct(cash_now, stocks_total),
        ),
    ]
    plan = analysis.harvest(r, close, today)
    ticks = analysis.intraday(r, days[-INTRADAY_DAYS:], _Minutes(db), close)
    return AnalysisOut(
        as_of=as_of.isoformat(),
        value=str(last.value),
        invested=str(last.invested),
        pnl=str(last.value - last.invested),
        pnl_pct=_pct(last.value - last.invested, last.invested),
        points=[
            PointOut(day=p.day.isoformat(), invested=str(p.invested), value=str(p.value))
            for p in r.points
        ],
        intraday=[TickOut(ts=t.ts, invested=str(t.invested), value=str(t.value)) for t in ticks],
        days=span,
        portfolio=_returns(cash, span),
        nifty=_returns(bench, span),
        market_cap=_groups(held, cap, total, stocks, order=list(CAP_NAMES.values())),
        sectors=_groups(held, sector, total, stocks, order=sector_order),
        assets=assets,
        fy=fy,
        stcg=str(plan.stcg),
        ltcg=str(plan.ltcg),
        harvest=[
            HarvestOut(
                symbol=insts[h.token].symbol if h.token in insts else h.token,
                name=insts[h.token].name if h.token in insts else "",
                qty=h.qty,
                short_loss=str(h.short_loss),
                long_loss=str(h.long_loss),
            )
            for h in plan.rows
        ],
        saving=str(plan.saving),
    )
