"""Copies of big series blobs on the GitHub runner's disk, so nightly jobs do not download from
the database what they already have (Supabase counts every byte sent out).

On only when BLOB_CACHE_DIR is set (the jobs set it; the website never does). A copy is valid
while the row's updated_at is unchanged: every writer sets updated_at, so a changed row is
always fetched again. The folder is kept between runs by actions/cache."""

import os
from datetime import UTC, datetime
from pathlib import Path

ENV = "BLOB_CACHE_DIR"


def folder() -> Path | None:
    raw = os.environ.get(ENV, "").strip()
    return Path(raw) if raw else None


def stamp(at: datetime) -> str:
    """updated_at as text that is the same from Postgres, SQLite and Python."""
    aware = at if at.tzinfo else at.replace(tzinfo=UTC)
    return f"{aware.timestamp():.6f}"


def _path(base: Path, kind: str, key: tuple[str, ...]) -> Path:
    return base / kind / "_".join(key)


def get(kind: str, key: tuple[str, ...], at: datetime) -> bytes | None:
    base = folder()
    if base is None:
        return None
    f = _path(base, kind, key)
    try:
        raw = f.read_bytes()
    except OSError:
        return None
    head, sep, blob = raw.partition(b"\n")
    return blob if sep and head.decode() == stamp(at) else None


def put(kind: str, key: tuple[str, ...], at: datetime, blob: bytes) -> None:
    base = folder()
    if base is None:
        return
    f = _path(base, kind, key)
    f.parent.mkdir(parents=True, exist_ok=True)
    tmp = f.parent / (f.name + ".tmp")
    tmp.write_bytes(stamp(at).encode() + b"\n" + blob)
    tmp.replace(f)
