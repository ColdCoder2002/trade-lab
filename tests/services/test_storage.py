"""Storage guard: cache cap, pinned stocks, view-only mode."""

from datetime import timedelta

import pytest
from sqlalchemy.orm import Session, sessionmaker

from backend.db.models import (
    CandleSeries,
    CandleUsage,
    Drawing,
    Instrument,
    PaperOrder,
    User,
    Watchlist,
    WatchlistItem,
    utcnow,
)
from backend.services import storage
from tests.conftest import seed_instruments

INFY = "1594"
EXTRA = {INFY: "INFY", "3787": "WIPRO", "1333": "HDFCBANK", "4963": "ICICIBANK"}


def setup(factory: sessionmaker[Session]) -> None:
    seed_instruments(factory)
    with factory() as s:
        for token, symbol in EXTRA.items():
            s.add(Instrument(token=token, symbol=symbol, name=symbol, kind="EQ"))
        s.commit()


def put(s: Session, token: str, size: int, interval: str = "1d") -> None:
    s.add(
        CandleSeries(
            token=token, interval=interval, data=b"x" * size, count=1, first_ts=0, last_ts=0
        )
    )
    s.commit()


def seen(s: Session, token: str, hours_ago: int) -> None:
    s.merge(CandleUsage(token=token, last_viewed_at=utcnow() - timedelta(hours=hours_ago)))
    s.commit()


def tokens(s: Session) -> set[str]:
    return {r.token for r in s.query(CandleSeries)}


def test_evicts_least_recently_opened_first(session_factory: sessionmaker[Session]) -> None:
    setup(session_factory)
    with session_factory() as s:
        put(s, "2885", 500)  # RELIANCE: preload, never evicted
        for t in ("1594", "3787", "1333"):
            put(s, t, 100)
            put(s, t, 50, "15m")
        seen(s, "1594", 1)
        seen(s, "3787", 30)
        # HDFCBANK never opened since tracking began -> oldest
        removed = storage.evict_cache(s, cap=200)
        assert removed == ["1333", "3787"]
        assert tokens(s) == {"2885", "1594"}
        assert s.get(CandleUsage, "3787") is None
        assert storage.evict_cache(s, cap=200) == []


def test_pinned_stocks_are_never_evicted(session_factory: sessionmaker[Session]) -> None:
    setup(session_factory)
    with session_factory() as s:
        user = User(client_code="OWNER1", name="Owner")
        s.add(user)
        s.flush()
        wl = Watchlist(user_id=user.id, name="Main")
        s.add(wl)
        s.flush()
        s.add(WatchlistItem(watchlist_id=wl.id, token=INFY))
        s.add(Drawing(user_id=user.id, symbol="WIPRO", data="{}"))
        s.add(
            PaperOrder(
                user_id=user.id,
                token="4963",  # noqa: S106 - instrument token, not a secret
                symbol="ICICIBANK",
                side="buy",
                product="CNC",
                kind="LIMIT",
                qty=1,
                price=1,
                ref_price=1,
                status="OPEN",
                active_from=0,
            )
        )
        s.commit()
        for t in ("1594", "3787", "1333", "4963"):
            put(s, t, 100)
        assert storage.pinned_tokens(s) >= {"2885", "11536", "3045", "1594", "3787", "4963"}
        assert storage.evict_cache(s, cap=0) == ["1333"]
        assert tokens(s) == {"1594", "3787", "4963"}


def test_touch_writes_at_most_hourly(session_factory: sessionmaker[Session]) -> None:
    setup(session_factory)
    with session_factory() as s:
        now = utcnow()
        storage.touch(s, "1594", now)
        storage.touch(s, "1594", now + timedelta(minutes=30))
        row = s.get(CandleUsage, "1594")
        assert row is not None and row.last_viewed_at.replace(tzinfo=None) == now.replace(
            tzinfo=None
        )
        storage.touch(s, "1594", now + timedelta(hours=2))
        s.refresh(row)
        assert row.last_viewed_at.replace(tzinfo=None) == (now + timedelta(hours=2)).replace(
            tzinfo=None
        )


def test_report_and_view_only(
    session_factory: sessionmaker[Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    setup(session_factory)
    with session_factory() as s:
        put(s, "2885", 300)
        put(s, "1594", 200)
        rep = storage.report(s)
        areas = {a.name: a.used_bytes for a in rep.areas}
        assert (areas["preload_candles"], areas["cached_candles"], rep.cached_stocks) == (
            300,
            200,
            1,
        )
        assert rep.ok and not rep.view_only
        # the area budgets add up to exactly what may be used (500 - 100 MB)
        assert sum(a.budget_bytes for a in rep.areas) == storage.VIEW_ONLY_AT
        assert not storage.view_only(s)
        monkeypatch.setattr(storage, "db_bytes", lambda db: storage.VIEW_ONLY_AT)
        assert storage.view_only(s)
