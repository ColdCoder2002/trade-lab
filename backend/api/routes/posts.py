"""The TradeLab Daily: short market posts. Both users read all posts (the one place where
their data is shared, owner's decision 2026-12-13); only the author can edit or delete."""

from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Response
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.api.deps import require_user
from backend.core.errors import ApiError
from backend.db.models import Post, User, utcnow
from backend.db.session import get_db

router = APIRouter(prefix="/api/posts")

UserDep = Annotated[User, Depends(require_user)]
Db = Annotated[Session, Depends(get_db)]
Tag = Literal["Idea", "Pattern", "Note", "Market"]


class PostIn(BaseModel):
    tag: Tag = "Note"
    title: str = Field(min_length=1, max_length=140)
    body: str = Field(default="", max_length=5000)

    @field_validator("title", "body")
    @classmethod
    def _trim(cls, v: str) -> str:
        return v.strip()

    @field_validator("title")
    @classmethod
    def _not_blank(cls, v: str) -> str:
        if not v:
            raise ValueError("Write a title.")
        return v


class PostOut(BaseModel):
    id: int
    tag: str
    title: str
    body: str
    author: str
    mine: bool
    created_at: datetime
    edited: bool


def _out(p: Post, author: User, me: User) -> PostOut:
    return PostOut(
        id=p.id,
        tag=p.tag,
        title=p.title,
        body=p.body,
        author=author.name or author.client_code,
        mine=p.user_id == me.id,
        created_at=p.created_at,
        # SQLite hands back naive datetimes, Postgres aware ones: compare without the zone
        edited=p.updated_at.replace(tzinfo=None) > p.created_at.replace(tzinfo=None),
    )


def _own(db: Session, user: User, post_id: int) -> Post:
    p = db.scalar(select(Post).where(Post.id == post_id, Post.user_id == user.id))
    if p is None:
        raise ApiError(404, "not_found", "Post not found.")
    return p


@router.get("", response_model=list[PostOut])
def list_posts(
    user: UserDep, db: Db, limit: Annotated[int, Query(ge=1, le=100)] = 30
) -> list[PostOut]:
    rows = db.execute(
        select(Post, User)
        .join(User, User.id == Post.user_id)
        .order_by(Post.created_at.desc(), Post.id.desc())
        .limit(limit)
    ).all()
    return [_out(p, a, user) for p, a in rows]


@router.post("", response_model=PostOut, status_code=201)
def create_post(body: PostIn, user: UserDep, db: Db) -> PostOut:
    now = utcnow()
    p = Post(
        user_id=user.id,
        tag=body.tag,
        title=body.title,
        body=body.body,
        created_at=now,
        updated_at=now,
    )
    db.add(p)
    db.commit()
    return _out(p, user, user)


@router.put("/{post_id}", response_model=PostOut)
def edit_post(post_id: int, body: PostIn, user: UserDep, db: Db) -> PostOut:
    p = _own(db, user, post_id)
    p.tag, p.title, p.body, p.updated_at = body.tag, body.title, body.body, utcnow()
    db.commit()
    return _out(p, user, user)


@router.delete("/{post_id}", status_code=204)
def delete_post(post_id: int, user: UserDep, db: Db) -> Response:
    db.delete(_own(db, user, post_id))
    db.commit()
    return Response(status_code=204)
