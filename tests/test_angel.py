import httpx
import pytest

from backend import angel
from backend.angel import AngelClient, AngelError, BlockedEndpointError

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
