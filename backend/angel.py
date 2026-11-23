"""Minimal Angel SmartAPI client. Only allowlisted endpoints can be called."""

import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlencode

import httpx

BASE_URL = "https://apiconnect.angelone.in"
PUBLISHER_LOGIN_URL = "https://smartapi.angelone.in/publisher-login"

PROFILE = "/rest/secure/angelbroking/user/v1/getProfile"

# Paper trading only: anything not listed here is refused.
ALLOWED_PATHS = frozenset({PROFILE})

_RETRY_STATUSES = {429, 500, 502, 503, 504}


class BlockedEndpointError(Exception):
    pass


class AngelError(Exception):
    pass


@dataclass(frozen=True)
class Profile:
    client_code: str
    name: str


def publisher_login_url(api_key: str, state: str) -> str:
    return f"{PUBLISHER_LOGIN_URL}?{urlencode({'api_key': api_key, 'state': state})}"


class AngelClient:
    def __init__(
        self,
        api_key: str,
        jwt: str,
        http: httpx.Client | None = None,
        sleep: Callable[[float], None] = time.sleep,
        retries: int = 3,
    ) -> None:
        self._api_key = api_key
        self._jwt = jwt
        self._http = http or httpx.Client(base_url=BASE_URL, timeout=10)
        self._sleep = sleep
        self._retries = retries

    def _headers(self) -> dict[str, str]:
        return {
            "Authorization": f"Bearer {self._jwt}",
            "Content-Type": "application/json",
            "Accept": "application/json",
            "X-UserType": "USER",
            "X-SourceID": "WEB",
            "X-ClientLocalIP": "127.0.0.1",
            "X-ClientPublicIP": "127.0.0.1",
            "X-MACAddress": "00:00:00:00:00:00",
            "X-PrivateKey": self._api_key,
        }

    def _request(self, method: str, path: str, json: Any = None) -> dict[str, Any]:
        if path not in ALLOWED_PATHS:
            raise BlockedEndpointError(path)
        for attempt in range(self._retries):
            try:
                res = self._http.request(method, path, headers=self._headers(), json=json)
            except httpx.TransportError as exc:
                if attempt == self._retries - 1:
                    raise AngelError("network error") from exc
            else:
                if res.status_code not in _RETRY_STATUSES:
                    break
                if attempt == self._retries - 1:
                    raise AngelError(f"http {res.status_code}")
            self._sleep(0.5 * 2**attempt)
        if res.status_code != 200:
            raise AngelError(f"http {res.status_code}")
        body: dict[str, Any] = res.json()
        if not body.get("status"):
            raise AngelError(str(body.get("errorcode") or body.get("message") or "failed"))
        return body

    def profile(self) -> Profile:
        data = self._request("GET", PROFILE).get("data") or {}
        code = str(data.get("clientcode", "")).strip()
        if not code:
            raise AngelError("profile without client code")
        return Profile(client_code=code.upper(), name=str(data.get("name", "")).strip())
