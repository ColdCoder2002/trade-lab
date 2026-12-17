from datetime import date
from decimal import Decimal
from typing import Any

from sqlalchemy import event
from sqlalchemy.orm import Session, sessionmaker

from backend.db.models import FnoSimFill
from backend.fno.paper.service import fills, reset, view_day
from backend.fno.paper.wallet import SIM
from tests.fno.paper.helpers import at


def test_view_day_is_the_last_session_out_of_hours() -> None:
    fri, sat, mon = date(2026, 1, 2), date(2026, 1, 3), date(2026, 1, 5)
    assert view_day(at(14, 0, fri)) == fri
    assert view_day(at(23, 30, fri)) == fri
    assert view_day(at(0, 10, sat)) == fri
    assert view_day(at(8, 0, mon)) == fri  # before Monday's open
    assert view_day(at(9, 15, mon)) == mon


def _fill(user_id: int, ts: int) -> FnoSimFill:
    return FnoSimFill(
        user_id=user_id,
        order_id=1,
        token="1036",  # noqa: S106
        symbol="NIFTY 26000 CE",
        opt="CE",
        strike=Decimal(26000),
        expiry=date(2026, 12, 22),
        lot_size=65,
        side="BUY",
        product="NRML",
        role="MAIN",
        qty=65,
        price=Decimal("100.50"),
        ts=ts,
        day=date(2026, 12, 17),
        charges=Decimal(20),
    )


def test_fills_download_only_new_ones(session_factory: sessionmaker[Session]) -> None:
    engine = session_factory.kw["bind"]
    reads: list[str] = []

    def spy(_c: Any, _cur: Any, sql: str, *_a: Any) -> None:
        if "fno_sim_fills.price" in sql:
            reads.append(sql)

    event.listen(engine, "before_cursor_execute", spy)
    with session_factory() as db:
        db.add_all([_fill(1, 100), _fill(1, 200), _fill(2, 150)])
        db.commit()
    with session_factory() as db:
        assert [f.ts for f in fills(db, 1, SIM)] == [100, 200]
        assert [f.ts for f in fills(db, 1, SIM)] == [100, 200]
    assert len(reads) == 1  # the second poll found nothing new
    with session_factory() as db:
        db.add(_fill(1, 300))
        db.commit()
        assert [f.ts for f in fills(db, 1, SIM)] == [100, 200, 300]
    assert "fno_sim_fills.id >" in reads[-1]  # only the new one
    with session_factory() as db:
        assert [f.ts for f in fills(db, 2, SIM)] == [150]  # each user their own
        reset(db, 1, SIM)
        db.commit()
        assert fills(db, 1, SIM) == []
        db.add(_fill(1, 50))
        db.commit()
        assert [f.ts for f in fills(db, 1, SIM)] == [50]
    event.remove(engine, "before_cursor_execute", spy)
