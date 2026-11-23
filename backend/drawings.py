"""Chart drawings per user and symbol: horizontal lines and trend lines (validated JSON)."""

import json
from typing import Annotated, Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from backend import instruments
from backend.auth import require_user
from backend.db import get_db
from backend.errors import ApiError
from backend.models import Drawing, User, utcnow

router = APIRouter(prefix="/api/drawings")

Price = Annotated[float, Field(gt=0, lt=10_000_000, allow_inf_nan=False)]
Epoch = Annotated[int, Field(ge=0, lt=4_102_444_800)]  # before 2100
Color = Annotated[str, Field(pattern=r"^#[0-9a-fA-F]{6}$")]


class HLine(BaseModel):
    kind: Literal["hline"]
    price: Price
    color: Color = "#f59e0b"


class Trend(BaseModel):
    kind: Literal["trend"]
    t1: Epoch
    p1: Price
    t2: Epoch
    p2: Price
    color: Color = "#38bdf8"


Item = Annotated[HLine | Trend, Field(discriminator="kind")]


class DrawingsIO(BaseModel):
    items: list[Item] = Field(default=[], max_length=50)


def _symbol(db: Session, symbol: str) -> str:
    inst = instruments.by_symbol(db, symbol[:40])
    if inst is None:
        raise ApiError(404, "unknown_symbol", "Unknown symbol.")
    return inst.symbol


@router.get("/{symbol}", response_model=DrawingsIO)
def get_drawings(
    symbol: str,
    user: Annotated[User, Depends(require_user)],
    db: Annotated[Session, Depends(get_db)],
) -> DrawingsIO:
    row = db.get(Drawing, (user.id, _symbol(db, symbol)))
    return DrawingsIO.model_validate(json.loads(row.data)) if row else DrawingsIO()


@router.put("/{symbol}", response_model=DrawingsIO)
def put_drawings(
    symbol: str,
    body: DrawingsIO,
    user: Annotated[User, Depends(require_user)],
    db: Annotated[Session, Depends(get_db)],
) -> DrawingsIO:
    sym = _symbol(db, symbol)
    row = db.get(Drawing, (user.id, sym))
    if row is None:
        row = Drawing(user_id=user.id, symbol=sym)
        db.add(row)
    row.data = body.model_dump_json()
    row.updated_at = utcnow()
    db.commit()
    return body
