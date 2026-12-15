"""FastAPI application: routers, error handlers and the health check."""

import logging
import os
import time
from collections.abc import Awaitable, Callable
from datetime import datetime
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import FastAPI, Request, Response
from pydantic import BaseModel

from backend.api.routes import (
    alerts,
    auth,
    backtests,
    board,
    cron,
    drawings,
    fno,
    fno_calls,
    fno_journal,
    fno_live,
    fno_paper,
    fno_sim,
    fno_strategies,
    journal,
    live,
    market,
    multi,
    paper,
    pattern_journal,
    patterns,
    posts,
    recent,
    runs,
    scan,
    strategies,
    system,
    watchlists,
)
from backend.core import errors, logs
from backend.db import session as db
from backend.services import usage

IST = ZoneInfo("Asia/Kolkata")
log = logging.getLogger("trade_lab.api")


class Health(BaseModel):
    status: Literal["ok"]
    db: db.DbStatus
    time_ist: str


def create_app() -> FastAPI:
    logs.setup()
    app = FastAPI(title="Trade-Lab API", docs_url="/api/docs", openapi_url="/api/openapi.json")
    errors.install(app)
    for module in (
        auth,
        market,
        strategies,
        backtests,
        runs,
        multi,
        scan,
        system,
        cron,
        board,
        journal,
        recent,
        watchlists,
        posts,
        drawings,
        paper,
        alerts,
        patterns,
        pattern_journal,
        fno,
        fno_live,
        fno_paper,
        fno_sim,
        fno_strategies,
        fno_journal,
        fno_calls,
        live,
    ):
        app.include_router(module.router)

    if os.environ.get("VERCEL"):
        install_meter(app, usage.Meter(round(time.process_time() * 1000)))

    @app.get("/api/health", response_model=Health)
    def health() -> Health:
        return Health(status="ok", db=db.ping(), time_ist=datetime.now(IST).isoformat())

    return app


def install_meter(app: FastAPI, meter: usage.Meter) -> None:
    """Count calls and CPU of this API (only on Vercel: the GitHub jobs run their own copy)."""

    @app.middleware("http")
    async def count(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        cpu0, wall0 = time.process_time(), time.perf_counter()
        try:
            return await call_next(request)
        finally:
            meter.record(
                round((time.process_time() - cpu0) * 1000),
                round((time.perf_counter() - wall0) * 1000),
            )
            if meter.due():
                flush(meter)


def flush(meter: usage.Meter) -> None:
    engine = db.get_engine()
    if engine is None:
        return
    calls, cpu_ms, wall_ms = meter.take()
    try:
        usage.add(engine, datetime.now(IST).date(), calls, cpu_ms, wall_ms)
    except Exception:
        log.warning("usage_flush_failed", exc_info=True)


app = create_app()
