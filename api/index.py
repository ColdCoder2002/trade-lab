"""Trade-Lab API."""

from datetime import datetime
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import FastAPI
from pydantic import BaseModel

from backend import auth, backtest_api, cron, db, drawings, errors, logs, market, recent, watchlists

logs.setup()

IST = ZoneInfo("Asia/Kolkata")

app = FastAPI(title="Trade-Lab API", docs_url="/api/docs", openapi_url="/api/openapi.json")
errors.install(app)
app.include_router(auth.router)
app.include_router(market.router)
app.include_router(backtest_api.router)
app.include_router(cron.router)
app.include_router(recent.router)
app.include_router(watchlists.router)
app.include_router(drawings.router)


class Health(BaseModel):
    status: Literal["ok"]
    db: db.DbStatus
    time_ist: str


@app.get("/api/health", response_model=Health)
def health() -> Health:
    return Health(status="ok", db=db.ping(), time_ist=datetime.now(IST).isoformat())
