"""Run the API on this PC against its own SQLite database (never the production one).

  python scripts/local_dev.py            # API on http://127.0.0.1:8000 (then: npm run dev)
  python scripts/local_dev.py --fno      # also load today's Nifty F&O contracts
  python scripts/local_dev.py --sim-data # copy the stored F&O series from production (read only)

Secrets for local use are generated once into .local/dev.env (gitignored).
"""

import argparse
import base64
import os
import secrets
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LOCAL = ROOT / ".local"
ENV = LOCAL / "dev.env"
PY = sys.executable


def local_env() -> dict[str, str]:
    LOCAL.mkdir(exist_ok=True)
    if not ENV.exists():
        ENV.write_text(
            "\n".join(
                [
                    f"DATABASE_URL=sqlite:///{(LOCAL / 'dev.db').as_posix()}",
                    f"SESSION_ENC_KEY={base64.b64encode(secrets.token_bytes(32)).decode()}",
                    f"CRON_SECRET={secrets.token_urlsafe(32)}",
                    "ALLOWED_CLIENT_CODES=" + input("Allowed client codes (owner first, comma): "),
                ]
            )
            + "\n"
        )
    pairs = (line.split("=", 1) for line in ENV.read_text().splitlines() if "=" in line)
    out = {k: v for k, v in pairs}
    # the live relay (Cloudflare) key and address come from the project .env
    dotenv = ROOT / ".env"
    if dotenv.exists():
        for line in dotenv.read_text().splitlines():
            k, _, v = line.partition("=")
            if k.startswith("RELAY_") and v:
                out[k] = v
    return out


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--fno", action="store_true", help="load today's F&O contracts")
    p.add_argument("--sim-data", action="store_true", help="copy F&O series from production")
    args = p.parse_args()
    env = {**os.environ, **local_env()}
    os.environ.update(env)
    sys.path.insert(0, str(ROOT))
    from backend.db import session
    from backend.db.models import Base

    engine = session.get_engine()
    if engine is None or engine.dialect.name != "sqlite":
        raise SystemExit("local DB must be SQLite")
    Base.metadata.create_all(engine)
    if args.sim_data:
        copy_fno_series(engine)

    api = subprocess.Popen(  # noqa: S603 (fixed command)
        [PY, "-m", "uvicorn", "api.index:app", "--reload", "--port", "8000"], cwd=ROOT, env=env
    )
    if args.fno:
        for _ in range(30):
            try:
                urllib.request.urlopen("http://127.0.0.1:8000/api/health", timeout=2)
                break
            except OSError:
                time.sleep(1)
        cmd = [PY, "scripts/sync_fno.py", "--api", "http://127.0.0.1:8000", "--contracts-only"]
        subprocess.run(cmd, cwd=ROOT, env=env, check=False)  # noqa: S603
    api.wait()


def copy_fno_series(local: object) -> None:
    """Read fno_contracts and fno_series from production (DATABASE_URL_UNPOOLED in .env) and
    write them into the local SQLite DB, so the simulator has real days. Production is only read."""
    from sqlalchemy import create_engine, select
    from sqlalchemy.orm import Session

    from backend.db.models import FnoContract, FnoSeries

    url = ""
    for line in (ROOT / ".env").read_text().splitlines():
        k, _, v = line.partition("=")
        if k == "DATABASE_URL_UNPOOLED":
            url = v.strip().replace("postgres://", "postgresql+psycopg://", 1)
    if not url:
        raise SystemExit("DATABASE_URL_UNPOOLED missing in .env")
    prod = create_engine(url, execution_options={"postgresql_readonly": True})
    with Session(prod) as src, Session(local) as dst:  # type: ignore[arg-type]
        cols = [c.key for c in FnoContract.__table__.columns]
        for c in src.scalars(select(FnoContract)):
            dst.merge(FnoContract(**{k: getattr(c, k) for k in cols}))
        scols = [c.key for c in FnoSeries.__table__.columns]
        n = 0
        for row in src.scalars(select(FnoSeries)):
            dst.merge(FnoSeries(**{k: getattr(row, k) for k in scols}))
            n += 1
        dst.commit()
        src.rollback()
    print(f"copied {n} F&O series from production")


if __name__ == "__main__":
    main()
