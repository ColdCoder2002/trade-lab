"""Rows a table only ever gains (fills): each process keeps what it has read per user and
downloads only the rows added since. Deleting rows (a wallet reset) is noticed by the count,
then everything is read again. A column that may still change (an F&O fill held overnight
changes its product) is watched with `mark`. Supabase counts every byte sent out, and the paper
pages poll every few seconds."""

from collections.abc import Callable
from typing import Any, Protocol, cast

from sqlalchemy import ColumnElement, Select, func, select
from sqlalchemy.orm import Session


class _Row(Protocol):
    id: Any
    user_id: Any


# a number worked out by the database over a user's rows, and the same for the rows held here
type Mark[T] = tuple[ColumnElement[int], Callable[[list[T]], int]]

_HELD: dict[tuple[str, int], list[Any]] = {}


def _own[T](db: Session, q: Select[T]) -> list[T]:
    """Read, then taken out of the session: a rollback there would empty the kept copies."""
    out = cast(list[T], list(db.scalars(q)))
    for r in out:
        db.expunge(r)
    return out


def rows[T: _Row](
    db: Session,
    model: type[T],
    user_id: int,
    key: Callable[[T], tuple[int, ...]],
    mark: Mark[T] | None = None,
) -> list[T]:
    """Every row of this user, sorted by `key`; all read again when `mark` differs from the
    database (another process changed a row this one holds)."""
    name = (model.__name__, user_id)
    probe = select(func.count(model.id), func.max(model.id), mark[0] if mark else func.max(0))
    count, last, marked = db.execute(probe.where(model.user_id == user_id)).one()

    def same(rs: list[T]) -> bool:
        return len(rs) == count and (mark is None or mark[1](rs) == marked)

    held: list[T] = _HELD.get(name, [])
    held_last = max((r.id for r in held), default=0)
    if held and held_last == last and same(held):
        return list(held)
    q = select(model).where(model.user_id == user_id)
    if held and held_last <= (last or 0):
        new = _own(db, q.where(model.id > held_last))
        if same([*held, *new]):
            out = sorted([*held, *new], key=key)
            _HELD[name] = out
            return list(out)
    out = sorted(_own(db, q), key=key)
    _HELD[name] = out
    return list(out)


def forget(user_id: int | None = None) -> None:
    for name in [k for k in _HELD if user_id is None or k[1] == user_id]:
        del _HELD[name]
