from fastapi.testclient import TestClient

OWNER = {"client_code": "OWNER1", "mpin": "1111", "totp": "123456"}
FRIEND = {"client_code": "FRIEND2", "mpin": "2222", "totp": "654321", "api_key": "friendKey22"}
URL = "/api/posts"


def login(client: TestClient, who: dict[str, str]) -> None:
    client.cookies.clear()
    assert client.post("/api/auth/login", json=who).status_code == 200


def test_requires_login(client: TestClient) -> None:
    assert client.get(URL).status_code == 401
    assert client.post(URL, json={"title": "x"}).status_code == 401


def test_write_list_edit_delete(client: TestClient) -> None:
    login(client, OWNER)
    first = client.post(
        URL, json={"tag": "Idea", "title": "  PSU banks next week ", "body": "SBIN above 975."}
    )
    assert first.status_code == 201
    p = first.json()
    assert (p["title"], p["tag"], p["mine"], p["edited"]) == (
        "PSU banks next week",
        "Idea",
        True,
        False,
    )
    client.post(URL, json={"title": "IT keeps slipping"})
    assert [x["title"] for x in client.get(URL).json()] == [
        "IT keeps slipping",
        "PSU banks next week",
    ]

    edited = client.put(
        f"{URL}/{p['id']}", json={"tag": "Market", "title": "PSU banks", "body": ""}
    )
    assert (edited.json()["title"], edited.json()["tag"]) == ("PSU banks", "Market")
    assert client.delete(f"{URL}/{p['id']}").status_code == 204
    assert [x["title"] for x in client.get(URL).json()] == ["IT keeps slipping"]


def test_bad_input_is_refused(client: TestClient) -> None:
    login(client, OWNER)
    assert client.post(URL, json={"title": "   "}).status_code == 422
    assert client.post(URL, json={"title": "x" * 141}).status_code == 422
    assert client.post(URL, json={"title": "ok", "body": "x" * 5001}).status_code == 422
    assert client.post(URL, json={"title": "ok", "tag": "Spam"}).status_code == 422


def test_both_users_read_but_only_the_author_changes(client: TestClient) -> None:
    login(client, OWNER)
    pid = client.post(URL, json={"title": "Owner's post"}).json()["id"]
    login(client, FRIEND)
    seen = client.get(URL).json()
    assert [(x["title"], x["mine"]) for x in seen] == [("Owner's post", False)]
    assert client.put(f"{URL}/{pid}", json={"title": "hijack"}).status_code == 404
    assert client.delete(f"{URL}/{pid}").status_code == 404
    client.post(URL, json={"title": "Friend's post"})
    login(client, OWNER)
    assert [(x["title"], x["mine"]) for x in client.get(URL).json()] == [
        ("Friend's post", False),
        ("Owner's post", True),
    ]
