"""Tickets for the Cloudflare live relay (workers/live/ticket.ts opens them).

A ticket carries the user's own Angel tokens, AES-256-GCM sealed with a key only our API and
the relay hold, so the browser can hand it over without being able to read it.
"""

import base64
import json
import os
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from backend.core import crypto
from backend.db.models import AuthSession, User

AAD = b"tl-relay-v1"
TICKET_AGE = timedelta(seconds=60)  # only to open the connection; the relay keeps the tokens


@dataclass(frozen=True)
class Ticket:
    value: str
    expires_at: datetime


def seal(payload: dict[str, object], relay_key: bytes) -> str:
    nonce = os.urandom(12)
    blob = nonce + AESGCM(relay_key).encrypt(nonce, json.dumps(payload).encode(), AAD)
    return base64.urlsafe_b64encode(blob).decode().rstrip("=")


def issue(
    user: User, session: AuthSession, api_key: str, enc_key: bytes, relay_key: bytes, now: datetime
) -> Ticket:
    ends = session.expires_at
    if ends.tzinfo is None:  # SQLite drops the zone; stored values are UTC
        ends = ends.replace(tzinfo=UTC)
    expires = min(now + TICKET_AGE, ends)
    payload = {
        "u": user.id,
        "c": user.client_code,
        "k": api_key,
        "j": crypto.decrypt(session.jwt_enc, enc_key),
        "f": crypto.decrypt(session.feed_enc, enc_key),
        "e": int(expires.timestamp()),
    }
    return Ticket(seal(payload, relay_key), expires)
