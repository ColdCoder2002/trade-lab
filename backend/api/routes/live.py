"""Live ticks: a short ticket for the Cloudflare relay (the browser then talks to it directly)."""

from datetime import datetime

from fastapi import APIRouter, Response
from pydantic import BaseModel

from backend.api.deps import Found, config_or_503
from backend.core import config
from backend.core.errors import ApiError
from backend.db.models import utcnow
from backend.services import api_keys, relay

router = APIRouter()


class TicketOut(BaseModel):
    url: str
    ticket: str
    expires_at: datetime


@router.post("/api/live/ticket", response_model=TicketOut)
def live_ticket(found: Found, response: Response) -> TicketOut:
    user, session = found
    url = config_or_503(config.relay_url)
    relay_key = config_or_503(config.relay_key)
    enc_key = config_or_503(config.session_key)
    api_key = api_keys.for_user(user, enc_key)
    if api_key is None:
        raise ApiError(401, "angel_session_expired", "Please log in again with your SmartAPI key.")
    t = relay.issue(user, session, api_key, enc_key, relay_key, utcnow())
    response.headers["Cache-Control"] = "no-store"
    return TicketOut(url=url, ticket=t.value, expires_at=t.expires_at)
