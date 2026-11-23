"""Neon Postgres connection."""

import os
from functools import lru_cache
from typing import Literal

from sqlalchemy import Engine, create_engine, text
from sqlalchemy.pool import NullPool


def _sqlalchemy_url(raw: str) -> str:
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
    return create_engine(_sqlalchemy_url(raw), poolclass=NullPool, pool_pre_ping=True)


DbStatus = Literal["ok", "not_configured", "error"]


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
