from datetime import date
from decimal import Decimal
from typing import Any

from sqlalchemy import event
from sqlalchemy.orm import Session, sessionmaker

from backend.services import instruments, mtf


def test_margins_are_read_once_until_the_list_changes(
    session_factory: sessionmaker[Session],
) -> None:
    with session_factory() as db:
        instruments.replace_master(
            db,
            [
                instruments.MasterItem("2885", "RELIANCE", "Reliance", "EQ", ""),
                instruments.MasterItem("11536", "TCS", "TCS", "EQ", ""),
            ],
            {},
        )
        mtf.replace(db, date(2026, 12, 16), {"RELIANCE": Decimal(20)})
    engine = session_factory.kw["bind"]
    full: list[str] = []

    def spy(_c: Any, _cur: Any, sql: str, *_a: Any) -> None:
        if "mtf_margins.margin" in sql:
            full.append(sql)

    event.listen(engine, "before_cursor_execute", spy)
    for _ in range(3):  # a paper poll every 3 s
        with session_factory() as db:
            assert mtf.margins(db) == {"2885": Decimal(20)}
    assert len(full) == 1
    with session_factory() as db:
        mtf.replace(db, date(2026, 12, 17), {"RELIANCE": Decimal(25), "TCS": Decimal(30)})
        assert mtf.margins(db) == {"2885": Decimal(25), "11536": Decimal(30)}
    assert len(full) == 2
    event.remove(engine, "before_cursor_execute", spy)
