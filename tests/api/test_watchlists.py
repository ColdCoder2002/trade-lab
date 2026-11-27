from fastapi.testclient import TestClient

OWNER = {"client_code": "OWNER1", "mpin": "1111", "totp": "123456"}
FRIEND = {"client_code": "FRIEND2", "mpin": "2222", "totp": "654321", "api_key": "friendKey22"}
URL = "/api/watchlists"


def login(client: TestClient, who: dict[str, str]) -> None:
    client.cookies.clear()
    assert client.post("/api/auth/login", json=who).status_code == 200


def test_requires_login(client: TestClient) -> None:
    assert client.get(URL).status_code == 401
    assert client.post(URL, json={"name": "x"}).status_code == 401


def test_default_list_is_created(client: TestClient) -> None:
    login(client, OWNER)
    lists = client.get(URL).json()
    assert [(w["name"], w["symbols"]) for w in lists] == [("My watchlist", [])]
    assert len(client.get(URL).json()) == 1  # not duplicated


def test_add_remove_reorder(client: TestClient) -> None:
    login(client, OWNER)
    wl = client.get(URL).json()[0]
    items = f"{URL}/{wl['id']}/items"
    client.post(items, json={"symbol": "tcs"})
    client.post(items, json={"symbol": "RELIANCE"})
    assert client.post(items, json={"symbol": "TCS"}).json()["symbols"] == ["TCS", "RELIANCE"]
    assert client.post(items, json={"symbol": "NOPE"}).status_code == 404
    assert client.put(items, json={"symbols": ["RELIANCE", "TCS"]}).json()["symbols"] == [
        "RELIANCE",
        "TCS",
    ]
    assert client.put(items, json={"symbols": ["RELIANCE"]}).status_code == 422
    assert client.delete(f"{items}/TCS").json()["symbols"] == ["RELIANCE"]


def test_create_rename_delete_and_limit(client: TestClient) -> None:
    login(client, OWNER)
    client.get(URL)
    created = client.post(URL, json={"name": " Banks "}).json()
    assert created["name"] == "Banks"
    assert client.patch(f"{URL}/{created['id']}", json={"name": "PSU"}).json()["name"] == "PSU"
    for i in range(8):
        assert client.post(URL, json={"name": f"L{i}"}).status_code == 201
    assert client.post(URL, json={"name": "eleventh"}).status_code == 409
    assert client.delete(f"{URL}/{created['id']}").status_code == 204
    assert client.post(URL, json={"name": ""}).status_code == 422


def test_users_cannot_touch_each_others_lists(client: TestClient) -> None:
    login(client, OWNER)
    owner_list = client.get(URL).json()[0]
    client.post(f"{URL}/{owner_list['id']}/items", json={"symbol": "TCS"})
    login(client, FRIEND)
    mine = client.get(URL).json()
    assert [w["symbols"] for w in mine] == [[]]
    other = owner_list["id"]
    assert client.post(f"{URL}/{other}/items", json={"symbol": "SBIN"}).status_code == 404
    assert client.delete(f"{URL}/{other}/items/TCS").status_code == 404
    assert client.patch(f"{URL}/{other}", json={"name": "x"}).status_code == 404
    assert client.delete(f"{URL}/{other}").status_code == 404
    login(client, OWNER)
    assert client.get(URL).json()[0]["symbols"] == ["TCS"]
