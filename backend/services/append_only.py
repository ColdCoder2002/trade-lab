"""Rows a table only ever gains (fills): each process keeps what it has read per user and
downloads only the rows added since. Deleting rows (a wallet reset) is noticed by the count,
then everything is read again. Supabase counts every byte sent out, and the paper pages poll
every few seconds."""

from collections.abc import Callable
from typing import Any, Protocol

from sqlalchemy import func, select
from sqlalchemy.orm import Session


class _Row(Protocol):
    id: Any
    user_id: Any


_HELD: dict[tuple[str, int], list[Any]] = {}


def rows[T: _Row](
    db: Session, model: type[T], user_id: int, key: Callable[[T], tuple[int, ...]]
) -> list[T]:
    """Every row of this user, sorted by `key`."""
    name = (model.__name__, user_id)
    count, last = db.execute(
        select(func.count(model.id), func.max(model.id)).where(model.user_id == user_id)
    ).one()
    held: list[T] = _HELD.get(name, [])
    held_last = max((r.id for r in held), default=0)
    if held and len(held) == count and held_last == last:
        return list(held)
    q = select(model).where(model.user_id == user_id)
    if held and held_last <= (last or 0):
        new = list(db.scalars(q.where(model.id > held_last)))
        if len(held) + len(new) == count:
            out = sorted([*held, *new], key=key)
            _HELD[name] = out
            return list(out)
    out = sorted(db.scalars(q), key=key)
    _HELD[name] = out
    return list(out)


def forget(user_id: int | None = None) -> None:
    for name in [k for k in _HELD if user_id is None or k[1] == user_id]:
        del _HELD[name]
