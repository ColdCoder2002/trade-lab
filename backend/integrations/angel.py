"""Minimal Angel SmartAPI client. Only allowlisted endpoints can be called."""

import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

import httpx

BASE_URL = "https://apiconnect.angelone.in"

LOGIN = "/rest/auth/angelbroking/user/v1/loginByPassword"
PROFILE = "/rest/secure/angelbroking/user/v1/getProfile"
CANDLES = "/rest/secure/angelbroking/historical/v1/getCandleData"
QUOTE = "/rest/secure/angelbroking/market/v1/quote"
OI = "/rest/secure/angelbroking/historical/v1/getOIData"

# Paper trading only: anything not listed here is refused.
ALLOWED_PATHS = frozenset({LOGIN, PROFILE, CANDLES, QUOTE, OI})

_RETRY_STATUSES = {429, 500, 502, 503, 504}
QUOTE_BATCH = 50


class BlockedEndpointError(Exception):
    pass


class AngelError(Exception):
    pass


class RejectedError(AngelError):
    """Angel answered but said no (e.g. wrong MPIN/TOTP)."""


class RateLimitedError(AngelError):
    """Angel kept saying "too many requests" after all retries."""


# AB1021 "Too many requests" can also come as a false positive, so it is retried.
_RATE_LIMIT_CODES = {"AB1021"}


@dataclass(frozen=True)
class Profile:
    client_code: str
    name: str


@dataclass(frozen=True)
class LoginTokens:
    jwt: str
    refresh: str
    feed: str


_SHARED: httpx.Client | None = None


def _shared_http() -> httpx.Client:
    """One pooled connection for the whole process: no new TLS handshake per request."""
    global _SHARED
    if _SHARED is None:
        _SHARED = httpx.Client(base_url=BASE_URL, timeout=10)
    return _SHARED


class Pacer:
    """Turns shared by several clients (e.g. every chart request of one user at once), so
    together they keep at least `min_interval` seconds between Angel calls."""

    def __init__(
        self,
        min_interval: float,
        clock: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        self._min_interval = min_interval
        self._clock = clock
        self._sleep = sleep
        self._lock = threading.Lock()
        self._next = -1e9

    def wait(self) -> None:
        with self._lock:  # book a turn, then wait for it outside the lock
            now = self._clock()
            start = max(now, self._next)
            self._next = start + self._min_interval
        if start > now:
            self._sleep(start - now)


class AngelClient:
    def __init__(
        self,
        api_key: str,
        jwt: str = "",
        http: httpx.Client | None = None,
        sleep: Callable[[float], None] = time.sleep,
        retries: int = 3,
        min_interval: float = 0.0,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._api_key = api_key
        self._jwt = jwt
        self._http = http or _shared_http()
        self._sleep = sleep
        self._retries = retries
        self._min_interval = min_interval
        self._clock = clock
        self._last_call = -1e9
        self._pacer: Pacer | None = None

    def fail_fast(self) -> None:
        """One attempt only: for pages that poll anyway (a retry would only add load)."""
        self._retries = 1

    def throttle(self, min_interval: float) -> None:
        """Keep at least this many seconds between calls (bulk jobs)."""
        self._min_interval = min_interval

    def pace_with(self, pacer: Pacer) -> None:
        """Take turns with every other client using this pacer."""
        self._pacer = pacer

    def _wait_turn(self) -> None:
        if self._pacer is not None:
            self._pacer.wait()
            return
        wait = self._last_call + self._min_interval - self._clock()
        if wait > 0:
            self._sleep(wait)
        self._last_call = self._clock()

    def _headers(self) -> dict[str, str]:
        headers = {
            "Content-Type": "application/json",
            "Accept": "application/json",
            "X-UserType": "USER",
            "X-SourceID": "WEB",
            "X-ClientLocalIP": "127.0.0.1",
            "X-ClientPublicIP": "127.0.0.1",
            "X-MACAddress": "00:00:00:00:00:00",
            "X-PrivateKey": self._api_key,
        }
        if self._jwt:
            headers["Authorization"] = f"Bearer {self._jwt}"
        return headers

    def _request(self, method: str, path: str, json: Any = None) -> dict[str, Any]:
        if path not in ALLOWED_PATHS:
            raise BlockedEndpointError(path)
        for attempt in range(self._retries):
            last = attempt == self._retries - 1
            self._wait_turn()
            try:
                res = self._http.request(method, path, headers=self._headers(), json=json)
            except httpx.TransportError as exc:
                if last:
                    raise AngelError("network error") from exc
                self._sleep(0.5 * 2**attempt)
                continue
            if _rate_limited(res):
                if last:
                    raise RateLimitedError("too many requests")
                self._sleep(1.0 * 2**attempt)
                continue
            if res.status_code in _RETRY_STATUSES:
                if last:
                    raise AngelError(f"http {res.status_code}")
                self._sleep(0.5 * 2**attempt)
                continue
            break
        if res.status_code != 200:
            raise AngelError(f"http {res.status_code}")
        body: dict[str, Any] = res.json()
        if not body.get("status"):
            raise RejectedError(str(body.get("errorcode") or body.get("message") or "failed"))
        return body

    def login(self, client_code: str, mpin: str, totp: str) -> LoginTokens:
        body = {"clientcode": client_code, "password": mpin, "totp": totp}
        data = self._request("POST", LOGIN, json=body).get("data") or {}
        jwt = str(data.get("jwtToken", "")).removeprefix("Bearer ").strip()
        if not jwt:
            raise AngelError("login without token")
        self._jwt = jwt
        return LoginTokens(
            jwt=jwt,
            refresh=str(data.get("refreshToken", "")),
            feed=str(data.get("feedToken", "")),
        )

    def candles(
        self, exchange: str, token: str, interval: str, start: str, end: str
    ) -> list[list[Any]]:
        """Raw rows [timestamp, open, high, low, close, volume]. Dates as 'YYYY-MM-DD HH:MM' IST."""
        body = {
            "exchange": exchange,
            "symboltoken": token,
            "interval": interval,
            "fromdate": start,
            "todate": end,
        }
        data = self._request("POST", CANDLES, json=body).get("data")
        return list(data or [])

    def open_interest(
        self, exchange: str, token: str, interval: str, start: str, end: str
    ) -> list[tuple[str, int]]:
        """F&O open interest per candle as (timestamp, oi); same arguments as candles()."""
        body = {
            "exchange": exchange,
            "symboltoken": token,
            "interval": interval,
            "fromdate": start,
            "todate": end,
        }
        data = self._request("POST", OI, json=body).get("data") or []
        return [(str(r["time"]), int(r.get("oi") or 0)) for r in data if r.get("time")]

    def quote_ohlc(self, exchange: str, token: str) -> dict[str, Any]:
        """One instrument in OHLC mode: ltp, open, high, low, close (= previous close)."""
        body = {"mode": "OHLC", "exchangeTokens": {exchange: [token]}}
        data = self._request("POST", QUOTE, json=body).get("data") or {}
        fetched = data.get("fetched") or []
        if not fetched:
            raise AngelError("quote not available")
        return dict(fetched[0])

    def quotes_ohlc(self, exchange: str, tokens: list[str]) -> list[dict[str, Any]]:
        """Up to 50 instruments per call (Angel's limit); unknown tokens are skipped."""
        if len(tokens) > QUOTE_BATCH:
            raise ValueError("too many tokens for one quote call")
        body = {"mode": "OHLC", "exchangeTokens": {exchange: tokens}}
        data = self._request("POST", QUOTE, json=body).get("data") or {}
        return [dict(x) for x in data.get("fetched") or []]

    def quotes_full(self, exchange: str, tokens: list[str]) -> list[dict[str, Any]]:
        """Like quotes_ohlc plus market depth (best 5 bids / asks), up to 50 instruments."""
        if len(tokens) > QUOTE_BATCH:
            raise ValueError("too many tokens for one quote call")
        body = {"mode": "FULL", "exchangeTokens": {exchange: tokens}}
        data = self._request("POST", QUOTE, json=body).get("data") or {}
        return [dict(x) for x in data.get("fetched") or []]

    def quotes_full_multi(self, tokens: dict[str, list[str]]) -> list[dict[str, Any]]:
        """FULL quotes across exchanges in one call ({"NSE": [...], "NFO": [...]}), 50 in all."""
        if sum(len(v) for v in tokens.values()) > QUOTE_BATCH:
            raise ValueError("too many tokens for one quote call")
        body = {"mode": "FULL", "exchangeTokens": {k: v for k, v in tokens.items() if v}}
        data = self._request("POST", QUOTE, json=body).get("data") or {}
        return [dict(x) for x in data.get("fetched") or []]

    def profile(self) -> Profile:
        data = self._request("GET", PROFILE).get("data") or {}
        code = str(data.get("clientcode", "")).strip()
        if not code:
            raise AngelError("profile without client code")
        return Profile(client_code=code.upper(), name=str(data.get("name", "")).strip())


def _rate_limited(res: httpx.Response) -> bool:
    """Angel signals rate limits as 429, as 403 "exceeding access rate", or as AB1021."""
    if res.status_code == 429:
        return True
    if res.status_code == 403 and "access rate" in res.text.lower():
        return True
    if res.status_code != 200:
        return False
    try:
        body = res.json()
    except ValueError:
        return False
    return isinstance(body, dict) and str(body.get("errorcode", "")) in _RATE_LIMIT_CODES
