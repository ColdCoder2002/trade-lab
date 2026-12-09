"""FastAPI application: routers, error handlers and the health check."""

from datetime import datetime
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import FastAPI
from pydantic import BaseModel

from backend.api.routes import (
    alerts,
    auth,
    backtests,
    board,
    cron,
    drawings,
    fno,
    fno_live,
    journal,
    live,
    market,
    multi,
    paper,
    pattern_journal,
    patterns,
    recent,
    runs,
    scan,
    strategies,
    system,
    watchlists,
)
from backend.core import errors, logs
from backend.db import session as db

IST = ZoneInfo("Asia/Kolkata")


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
        drawings,
        paper,
        alerts,
        patterns,
        pattern_journal,
        fno,
        fno_live,
        live,
    ):
        app.include_router(module.router)

    @app.get("/api/health", response_model=Health)
    def health() -> Health:
        return Health(status="ok", db=db.ping(), time_ist=datetime.now(IST).isoformat())

    return app


app = create_app()
