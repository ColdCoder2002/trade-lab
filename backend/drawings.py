"""Chart drawings per user and symbol (validated JSON, one row per user + symbol).

A drawing is a kind (from an allowlist), anchor points (epoch seconds + price) and a style.
Older saves ({kind: hline, price} / {kind: trend, t1, p1, t2, p2}) are upgraded on read.
"""

import json
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy.orm import Session

from backend import instruments
from backend.auth import require_user
from backend.db import get_db
from backend.errors import ApiError
from backend.models import Drawing, User, utcnow

router = APIRouter(prefix="/api/drawings")

Price = Annotated[float, Field(gt=-10_000_000, lt=10_000_000, allow_inf_nan=False)]
Epoch = Annotated[int, Field(ge=0, lt=4_102_444_800)]  # before 2100
Color = Annotated[
    str,
    Field(
        pattern=r"^(#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?|rgba\(\d{1,3},\d{1,3},\d{1,3},(0|1|0?\.\d{1,3})\))$"
    ),
]

# Number of anchor points per kind; None = free (brush, path), up to MAX_POINTS.
POINTS: dict[str, int | None] = {
    "trend": 2,
    "ray": 2,
    "info": 2,
    "extended": 2,
    "angle": 2,
    "hline": 1,
    "hray": 1,
    "vline": 1,
    "cross": 1,
}
Kind = Literal["trend", "ray", "info", "extended", "angle", "hline", "hray", "vline", "cross"]
MAX_POINTS = 2000
MAX_ITEMS = 300


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Point(Strict):
    t: Epoch
    p: Price


class Style(Strict):
    color: Color = "#2962ff"
    width: int = Field(default=2, ge=1, le=4)
    line: Literal["solid", "dashed", "dotted"] = "solid"
    extendLeft: bool = False  # noqa: N815 (matches the frontend JSON)
    extendRight: bool = False  # noqa: N815
    showPrice: bool = True  # noqa: N815
    text: str = Field(default="", max_length=500)
    textColor: Color = "#2962ff"  # noqa: N815
    fontSize: int = Field(default=14, ge=8, le=40)  # noqa: N815


class Timeframes(Strict):
    minutes: bool = True
    hours: bool = True
    days: bool = True
    weeks: bool = True
    months: bool = True


class Item(Strict):
    id: str = Field(pattern=r"^[A-Za-z0-9_-]{1,40}$")
    kind: Kind
    points: list[Point] = Field(min_length=1, max_length=MAX_POINTS)
    style: Style = Style()
    locked: bool = False
    hidden: bool = False
    show: Timeframes = Timeframes()

    @model_validator(mode="after")
    def _point_count(self) -> "Item":
        need = POINTS[self.kind]
        if need is not None and len(self.points) != need:
            raise ValueError(f"{self.kind} needs {need} point(s)")
        return self


def _upgrade(i: int, raw: Any) -> Any:
    """Turn a pre-2026-11-24 item into the current shape."""
    if not isinstance(raw, dict) or "points" in raw:
        return raw
    color = raw.get("color", "#2962ff")
    if raw.get("kind") == "hline":
        points = [{"t": 0, "p": raw.get("price")}]
    elif raw.get("kind") == "trend":
        points = [{"t": raw.get(f"t{n}"), "p": raw.get(f"p{n}")} for n in (1, 2)]
    else:
        return raw
    return {"id": f"old{i}", "kind": raw["kind"], "points": points, "style": {"color": color}}


class DrawingsIO(Strict):
    items: list[Item] = Field(default=[], max_length=MAX_ITEMS)

    @model_validator(mode="before")
    @classmethod
    def _legacy(cls, data: Any) -> Any:
        if isinstance(data, dict) and isinstance(data.get("items"), list):
            return {**data, "items": [_upgrade(i, x) for i, x in enumerate(data["items"])]}
        return data

    @model_validator(mode="after")
    def _unique_ids(self) -> "DrawingsIO":
        if len({x.id for x in self.items}) != len(self.items):
            raise ValueError("drawing ids must be unique")
        return self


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
    data = body.model_dump_json()
    if len(data) > 400_000:
        raise ApiError(413, "too_large", "Too many drawings on this chart. Remove some first.")
    sym = _symbol(db, symbol)
    row = db.get(Drawing, (user.id, sym))
    if row is None:
        row = Drawing(user_id=user.id, symbol=sym)
        db.add(row)
    row.data = data
    row.updated_at = utcnow()
    db.commit()
    return body
