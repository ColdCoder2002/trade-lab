"""Watchlists: up to 10 lists per user, 50 symbols each. Every query is scoped by user."""

from typing import Annotated

from fastapi import APIRouter, Depends, Response
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from backend.api.deps import require_user
from backend.core.errors import ApiError
from backend.db.models import Instrument, User, Watchlist, WatchlistItem
from backend.db.session import get_db
from backend.services import instruments

router = APIRouter(prefix="/api/watchlists")

MAX_LISTS = 10
MAX_ITEMS = 50
DEFAULT_NAME = "My watchlist"

UserDep = Annotated[User, Depends(require_user)]
Db = Annotated[Session, Depends(get_db)]


class WatchlistOut(BaseModel):
    id: int
    name: str
    symbols: list[str]


class NameIn(BaseModel):
    name: str = Field(min_length=1, max_length=40)


class SymbolIn(BaseModel):
    symbol: str = Field(min_length=1, max_length=40)


class OrderIn(BaseModel):
    symbols: list[str] = Field(max_length=MAX_ITEMS)


def _own(db: Session, user: User, list_id: int) -> Watchlist:
    wl = db.scalar(select(Watchlist).where(Watchlist.id == list_id, Watchlist.user_id == user.id))
    if wl is None:
        raise ApiError(404, "not_found", "Watchlist not found.")
    return wl


def _symbols(db: Session, wl: Watchlist) -> list[str]:
    q = (
        select(Instrument.symbol)
        .join(WatchlistItem, WatchlistItem.token == Instrument.token)
        .where(WatchlistItem.watchlist_id == wl.id)
        .order_by(WatchlistItem.position, Instrument.symbol)
    )
    return list(db.scalars(q))


def _out(db: Session, wl: Watchlist) -> WatchlistOut:
    return WatchlistOut(id=wl.id, name=wl.name, symbols=_symbols(db, wl))


@router.get("", response_model=list[WatchlistOut])
def list_watchlists(user: UserDep, db: Db) -> list[WatchlistOut]:
    lists = list(
        db.scalars(
            select(Watchlist)
            .where(Watchlist.user_id == user.id)
            .order_by(Watchlist.position, Watchlist.id)
        )
    )
    if not lists:
        wl = Watchlist(user_id=user.id, name=DEFAULT_NAME, position=0)
        db.add(wl)
        db.commit()
        lists = [wl]
    return [_out(db, wl) for wl in lists]


@router.post("", response_model=WatchlistOut, status_code=201)
def create_watchlist(body: NameIn, user: UserDep, db: Db) -> WatchlistOut:
    count = db.scalar(
        select(func.count()).select_from(Watchlist).where(Watchlist.user_id == user.id)
    )
    if (count or 0) >= MAX_LISTS:
        raise ApiError(409, "limit", f"You can have up to {MAX_LISTS} watchlists.")
    wl = Watchlist(user_id=user.id, name=body.name.strip(), position=count or 0)
    db.add(wl)
    db.commit()
    return _out(db, wl)


@router.patch("/{list_id}", response_model=WatchlistOut)
def rename_watchlist(list_id: int, body: NameIn, user: UserDep, db: Db) -> WatchlistOut:
    wl = _own(db, user, list_id)
    wl.name = body.name.strip()
    db.commit()
    return _out(db, wl)


@router.delete("/{list_id}", status_code=204)
def delete_watchlist(list_id: int, user: UserDep, db: Db) -> Response:
    wl = _own(db, user, list_id)
    db.execute(delete(WatchlistItem).where(WatchlistItem.watchlist_id == wl.id))
    db.delete(wl)
    db.commit()
    return Response(status_code=204)


@router.post("/{list_id}/items", response_model=WatchlistOut)
def add_item(list_id: int, body: SymbolIn, user: UserDep, db: Db) -> WatchlistOut:
    wl = _own(db, user, list_id)
    inst = instruments.by_symbol(db, body.symbol)
    if inst is None:
        raise ApiError(404, "unknown_symbol", "Unknown symbol.")
    if db.get(WatchlistItem, (wl.id, inst.token)) is None:
        count = db.scalar(
            select(func.count())
            .select_from(WatchlistItem)
            .where(WatchlistItem.watchlist_id == wl.id)
        )
        if (count or 0) >= MAX_ITEMS:
            raise ApiError(409, "limit", f"A watchlist holds up to {MAX_ITEMS} symbols.")
        db.add(WatchlistItem(watchlist_id=wl.id, token=inst.token, position=count or 0))
        db.commit()
    return _out(db, wl)


@router.delete("/{list_id}/items/{symbol}", response_model=WatchlistOut)
def remove_item(list_id: int, symbol: str, user: UserDep, db: Db) -> WatchlistOut:
    wl = _own(db, user, list_id)
    inst = instruments.by_symbol(db, symbol)
    if inst is not None:
        db.execute(
            delete(WatchlistItem).where(
                WatchlistItem.watchlist_id == wl.id, WatchlistItem.token == inst.token
            )
        )
        db.commit()
    return _out(db, wl)


@router.put("/{list_id}/items", response_model=WatchlistOut)
def reorder(list_id: int, body: OrderIn, user: UserDep, db: Db) -> WatchlistOut:
    wl = _own(db, user, list_id)
    current = _symbols(db, wl)
    wanted = [s.strip().upper() for s in body.symbols]
    if sorted(wanted) != sorted(current):
        raise ApiError(422, "invalid_input", "Order must contain exactly the current symbols.")
    tokens = {
        i.symbol: i.token
        for i in db.scalars(select(Instrument).where(Instrument.symbol.in_(wanted)))
    }
    for pos, sym in enumerate(wanted):
        item = db.get(WatchlistItem, (wl.id, tokens[sym]))
        if item is not None:
            item.position = pos
    db.commit()
    return _out(db, wl)
