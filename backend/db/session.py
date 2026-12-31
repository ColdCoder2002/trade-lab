"""Postgres connection (Supabase, through its transaction pooler)."""

import os
from collections.abc import Iterator
from functools import lru_cache
from typing import Literal

from sqlalchemy import Engine, create_engine, text
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import NullPool, QueuePool

from backend.core.errors import ApiError

DbStatus = Literal["ok", "not_configured", "error"]


def sqlalchemy_url(raw: str) -> str:
    # SQLAlchemy needs the psycopg driver prefix
    for prefix in ("postgres://", "postgresql://"):
        if raw.startswith(prefix):
            return "postgresql+psycopg://" + raw[len(prefix) :]
    return raw


@lru_cache(maxsize=1)
def get_engine() -> Engine | None:
    raw = os.environ.get("DATABASE_URL", "").strip()
    if not raw:
        return None
    url = sqlalchemy_url(raw)
    # a transaction pooler can't keep server-side prepared statements between calls
    args = {"prepare_threshold": None} if url.startswith("postgresql+psycopg://") else {}
    # On Vercel every request opens and closes its own connection. A job runner keeps its few
    # open: far from the database, reconnecting after every commit costs about a second.
    pool = QueuePool if os.environ.get("DB_KEEP_OPEN") == "1" else NullPool
    return create_engine(url, poolclass=pool, pool_pre_ping=True, connect_args=args)


def get_db() -> Iterator[Session]:
    engine = get_engine()
    if engine is None:
        raise ApiError(503, "db_unavailable", "Database is not configured.")
    with sessionmaker(engine, expire_on_commit=False)() as session:
        yield session


def ping() -> DbStatus:
    """Check DB connection without raising."""
    engine = get_engine()
    if engine is None:
        return "not_configured"
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
    except Exception:
        return "error"
    return "ok"
