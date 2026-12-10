import json

import httpx
import pytest

from backend.integrations import angel
from backend.integrations.angel import (
    AngelClient,
    AngelError,
    BlockedEndpointError,
    RateLimitedError,
    RejectedError,
)

ORDER_PATHS = [
    "/rest/secure/angelbroking/order/v1/placeOrder",
    "/rest/secure/angelbroking/order/v1/modifyOrder",
    "/rest/secure/angelbroking/order/v1/cancelOrder",
    "/rest/secure/angelbroking/order/v1/convertPosition",
    "/gtt-service/rest/secure/angelbroking/gtt/v1/createRule",
    "/gtt-service/rest/secure/angelbroking/gtt/v1/modifyRule",
    "/gtt-service/rest/secure/angelbroking/gtt/v1/cancelRule",
    "/rest/secure/angelbroking/edis/v1/verifyDis",
    "/rest/secure/angelbroking/edis/v1/generateTPIN",
]


def _client(handler: httpx.MockTransport | None = None) -> AngelClient:
    transport = handler or httpx.MockTransport(lambda r: httpx.Response(500))
    http = httpx.Client(base_url="https://angel.test", transport=transport)
    return AngelClient("key", "jwt", http=http, sleep=lambda _: None)


@pytest.mark.parametrize("path", ORDER_PATHS)
def test_order_endpoints_are_blocked(path: str) -> None:
    calls: list[httpx.Request] = []

    def handler(req: httpx.Request) -> httpx.Response:
        calls.append(req)
        return httpx.Response(200)

    c = _client(httpx.MockTransport(handler))
    with pytest.raises(BlockedEndpointError):
        c._request("POST", path, json={})
    assert calls == []


def test_allowlist_has_no_order_endpoints() -> None:
    for path in angel.ALLOWED_PATHS:
        assert "order/v1/place" not in path
        assert "/gtt" not in path
        assert "edis" not in path
        assert "modify" not in path.lower()
        assert "cancel" not in path.lower()


def test_client_has_no_order_methods() -> None:
    names = {n.lower() for n in dir(AngelClient)}
    assert not {n for n in names if any(w in n for w in ("order", "gtt", "cancel", "modify"))}


def test_profile_retries_then_succeeds() -> None:
    statuses = iter([503, 429, 200])

    def handler(req: httpx.Request) -> httpx.Response:
        code = next(statuses)
        body = {"status": True, "data": {"clientcode": "ab12", "name": "A"}}
        return httpx.Response(code, json=body if code == 200 else {})

    assert _client(httpx.MockTransport(handler)).profile() == angel.Profile("AB12", "A")


def test_profile_gives_up_after_retries() -> None:
    with pytest.raises(AngelError):
        _client().profile()


def test_profile_status_false_raises() -> None:
    t = httpx.MockTransport(lambda r: httpx.Response(200, json={"status": False}))
    with pytest.raises(AngelError):
        _client(t).profile()


def test_login_strips_bearer_and_sends_no_auth_header() -> None:
    seen: list[httpx.Request] = []

    def handler(req: httpx.Request) -> httpx.Response:
        seen.append(req)
        data = {"jwtToken": "Bearer abc", "refreshToken": "r", "feedToken": "f"}
        return httpx.Response(200, json={"status": True, "data": data})

    http = httpx.Client(base_url="https://angel.test", transport=httpx.MockTransport(handler))
    c = AngelClient("key", http=http)
    assert c.login("AB1", "1234", "123456") == angel.LoginTokens("abc", "r", "f")
    assert "authorization" not in seen[0].headers


def test_login_rejected() -> None:
    t = httpx.MockTransport(lambda r: httpx.Response(200, json={"status": False}))
    with pytest.raises(angel.RejectedError):
        _client(t).login("AB1", "1234", "123456")


BUSY = {"status": False, "errorcode": "AB1021", "message": "Too many requests"}
PROFILE_OK = {"status": True, "data": {"clientcode": "ab12", "name": "A"}}


def test_ab1021_is_retried_with_backoff() -> None:
    replies = iter([BUSY, BUSY, PROFILE_OK])
    sleeps: list[float] = []
    t = httpx.MockTransport(lambda r: httpx.Response(200, json=next(replies)))
    http = httpx.Client(base_url="https://angel.test", transport=t)
    c = AngelClient("key", "jwt", http=http, sleep=sleeps.append)
    assert c.profile() == angel.Profile("AB12", "A")
    assert sleeps == [1.0, 2.0]


def test_ab1021_gives_up_as_rate_limited_not_rejected() -> None:
    t = httpx.MockTransport(lambda r: httpx.Response(200, json=BUSY))
    with pytest.raises(RateLimitedError) as info:
        _client(t).profile()
    assert not isinstance(info.value, RejectedError)


def test_403_access_rate_is_retried() -> None:
    replies = iter(
        [
            httpx.Response(403, text="Access denied because of exceeding access rate"),
            httpx.Response(200, json=PROFILE_OK),
        ]
    )
    t = httpx.MockTransport(lambda r: next(replies))
    assert _client(t).profile().client_code == "AB12"


def test_other_403_is_not_retried() -> None:
    calls: list[httpx.Request] = []

    def handler(req: httpx.Request) -> httpx.Response:
        calls.append(req)
        return httpx.Response(403, text="Forbidden")

    with pytest.raises(AngelError):
        _client(httpx.MockTransport(handler)).profile()
    assert len(calls) == 1


def test_open_interest_parses_rows() -> None:
    def handler(req: httpx.Request) -> httpx.Response:
        assert req.url.path == angel.OI
        body = json.loads(req.content)
        assert body["exchange"] == "NFO" and body["interval"] == "FIVE_MINUTE"
        data = [
            {"time": "2026-12-01T09:15:00+05:30", "oi": 1200},
            {"time": "2026-12-01T09:20:00+05:30", "oi": None},
        ]
        return httpx.Response(200, json={"status": True, "data": data})

    got = _client(httpx.MockTransport(handler)).open_interest(
        "NFO", "1", "FIVE_MINUTE", "2026-12-01 00:00", "2026-12-01 23:59"
    )
    assert got == [("2026-12-01T09:15:00+05:30", 1200), ("2026-12-01T09:20:00+05:30", 0)]


def test_pacer_spaces_calls_of_clients_sharing_it() -> None:
    now = [100.0]
    slept: list[float] = []

    def sleep(s: float) -> None:
        slept.append(round(s, 2))
        now[0] += s

    pacer = angel.Pacer(0.35, clock=lambda: now[0], sleep=sleep)
    pacer.wait()  # first call goes at once
    pacer.wait()  # second waits its turn
    now[0] += 1.0  # a quiet second: the next call goes at once
    pacer.wait()
    assert slept == [0.35]
