"""Database engine (Neon Postgres).

Serverless functions are short-lived, so we use NullPool and let Neon's
pooled endpoint (DATABASE_URL) handle connection pooling.
"""

import os
from functools import lru_cache
from typing import Literal

from sqlalchemy import Engine, create_engine, text
from sqlalchemy.pool import NullPool


def _sqlalchemy_url(raw: str) -> str:
    # Neon gives postgres:// or postgresql://; SQLAlchemy needs the psycopg3 driver name.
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
    """Return 'ok', 'not_configured' or 'error'. Never raises, never leaks details."""
    engine = get_engine()
    if engine is None:
        return "not_configured"
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
    except Exception:
        return "error"
    return "ok"
