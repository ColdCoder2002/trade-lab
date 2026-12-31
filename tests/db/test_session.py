"""Connections: closed after every use on Vercel, kept open on a job runner."""

import pytest
from sqlalchemy.pool import NullPool, QueuePool

from backend.db import session


@pytest.mark.parametrize(("keep", "pool"), [(None, NullPool), ("1", QueuePool)])
def test_only_job_runners_keep_connections_open(
    monkeypatch: pytest.MonkeyPatch, keep: str | None, pool: type
) -> None:
    monkeypatch.setenv("DATABASE_URL", "postgresql://u:p@localhost:6543/x")
    monkeypatch.delenv("DB_KEEP_OPEN", raising=False)
    if keep:
        monkeypatch.setenv("DB_KEEP_OPEN", keep)
    session.get_engine.cache_clear()
    engine = session.get_engine()
    session.get_engine.cache_clear()
    assert engine is not None and type(engine.pool) is pool
