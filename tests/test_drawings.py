from fastapi.testclient import TestClient

OWNER = {"client_code": "OWNER1", "mpin": "1111", "totp": "123456"}
FRIEND = {"client_code": "FRIEND2", "mpin": "2222", "totp": "654321"}
URL = "/api/drawings/RELIANCE"
ITEMS = [
    {"kind": "hline", "price": 1400.5, "color": "#f59e0b"},
    {
        "kind": "trend",
        "t1": 1_700_000_000,
        "p1": 1300,
        "t2": 1_710_000_000,
        "p2": 1450,
        "color": "#38bdf8",
    },
]


def test_requires_login(client: TestClient) -> None:
    assert client.get(URL).status_code == 401


def test_save_and_load(client: TestClient) -> None:
    client.post("/api/auth/login", json=OWNER)
    assert client.get(URL).json() == {"items": []}
    assert client.put(URL, json={"items": ITEMS}).status_code == 200
    assert client.get("/api/drawings/reliance").json()["items"] == ITEMS


def test_rejects_bad_items(client: TestClient) -> None:
    client.post("/api/auth/login", json=OWNER)
    bad = [
        {"items": [{"kind": "circle", "price": 1}]},
        {"items": [{"kind": "hline", "price": -5}]},
        {"items": [{"kind": "hline", "price": 10, "color": "red;"}]},
        {"items": [{"kind": "hline", "price": 10}] * 51},
    ]
    for body in bad:
        assert client.put(URL, json=body).status_code == 422
    assert client.put("/api/drawings/NOPE", json={"items": []}).status_code == 404


def test_per_user(client: TestClient) -> None:
    client.post("/api/auth/login", json=OWNER)
    client.put(URL, json={"items": ITEMS})
    client.cookies.clear()
    client.post("/api/auth/login", json=FRIEND)
    assert client.get(URL).json() == {"items": []}
