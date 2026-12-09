"""Run the API on this PC against its own SQLite database (never the production one).

  python scripts/local_dev.py            # API on http://127.0.0.1:8000 (then: npm run dev)
  python scripts/local_dev.py --fno      # also load today's Nifty F&O contracts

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


if __name__ == "__main__":
    main()
