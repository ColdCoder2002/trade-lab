"""Trade-Lab API entrypoint (Vercel Python function).

All /api/* requests are rewritten to this single FastAPI app (see vercel.json).
"""

from datetime import datetime
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import FastAPI
from pydantic import BaseModel

from api import db

IST = ZoneInfo("Asia/Kolkata")

app = FastAPI(title="Trade-Lab API", docs_url="/api/docs", openapi_url="/api/openapi.json")


class Health(BaseModel):
    status: Literal["ok"]
    db: db.DbStatus
    time_ist: str


@app.get("/api/health", response_model=Health)
def health() -> Health:
    return Health(status="ok", db=db.ping(), time_ist=datetime.now(IST).isoformat())
