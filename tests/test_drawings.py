import json

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker

from backend.models import Drawing, User

OWNER = {"client_code": "OWNER1", "mpin": "1111", "totp": "123456"}
FRIEND = {"client_code": "FRIEND2", "mpin": "2222", "totp": "654321"}
URL = "/api/drawings/RELIANCE"
STYLE = {
    "color": "#f59e0b",
    "width": 2,
    "line": "solid",
    "extendLeft": False,
    "extendRight": False,
    "showPrice": True,
    "text": "",
    "textColor": "#2962ff",
    "fontSize": 14,
}
SHOW = {"minutes": True, "hours": True, "days": True, "weeks": True, "months": True}
ITEMS = [
    {
        "id": "a1",
        "kind": "hline",
        "points": [{"t": 1_700_000_000, "p": 1400.5}],
        "style": STYLE,
        "locked": False,
        "hidden": False,
        "show": SHOW,
    },
    {
        "id": "b2",
        "kind": "trend",
        "points": [{"t": 1_700_000_000, "p": 1300}, {"t": 1_710_000_000, "p": 1450}],
        "style": {**STYLE, "color": "rgba(41,98,255,0.5)", "line": "dashed", "text": "breakout"},
        "locked": True,
        "hidden": False,
        "show": {**SHOW, "minutes": False},
    },
]


def test_requires_login(client: TestClient) -> None:
    assert client.get(URL).status_code == 401


def test_save_and_load(client: TestClient) -> None:
    client.post("/api/auth/login", json=OWNER)
    assert client.get(URL).json() == {"items": []}
    assert client.put(URL, json={"items": ITEMS}).status_code == 200
    assert client.get("/api/drawings/reliance").json()["items"] == ITEMS


def test_defaults_fill_in(client: TestClient) -> None:
    client.post("/api/auth/login", json=OWNER)
    body = {"items": [{"id": "x", "kind": "vline", "points": [{"t": 1_700_000_000, "p": 1}]}]}
    out = client.put(URL, json=body).json()["items"][0]
    assert out["style"]["width"] == 2 and out["show"] == SHOW and out["locked"] is False


def test_rejects_bad_items(client: TestClient) -> None:
    client.post("/api/auth/login", json=OWNER)
    one = ITEMS[0]
    bad = [
        {"items": [{**one, "kind": "circle"}]},  # not an allowed kind
        {"items": [{**one, "points": []}]},
        {"items": [{**one, "kind": "trend"}]},  # trend needs 2 points
        {"items": [{**one, "style": {**STYLE, "color": "red;"}}]},
        {"items": [{**one, "style": {**STYLE, "width": 9}}]},
        {"items": [{**one, "style": {**STYLE, "text": "x" * 501}}]},
        {"items": [{**one, "style": {**STYLE, "onclick": "x"}}]},  # unknown field
        {"items": [{**one, "id": "../etc"}]},
        {"items": [one, one]},  # duplicate ids
        {"items": [{**one, "id": f"i{i}"} for i in range(301)]},
        {"items": [{**one, "points": [{"t": -1, "p": 10}]}]},
    ]
    for body in bad:
        assert client.put(URL, json=body).status_code == 422, body
    assert client.put("/api/drawings/NOPE", json={"items": []}).status_code == 404


def test_old_saves_are_upgraded(client: TestClient, session_factory: sessionmaker[Session]) -> None:
    client.post("/api/auth/login", json=OWNER)
    client.put(URL, json={"items": []})
    db = session_factory()
    user = db.query(User).filter_by(client_code="OWNER1").one()
    row = db.get(Drawing, (user.id, "RELIANCE"))
    assert row is not None
    row.data = json.dumps(
        {
            "items": [
                {"kind": "hline", "price": 1400.5, "color": "#f59e0b"},
                {"kind": "trend", "t1": 1, "p1": 2, "t2": 3, "p2": 4, "color": "#38bdf8"},
            ]
        }
    )
    db.commit()
    db.close()
    items = client.get(URL).json()["items"]
    assert [i["kind"] for i in items] == ["hline", "trend"]
    assert items[0]["points"] == [{"t": 0, "p": 1400.5}]
    assert items[1]["points"] == [{"t": 1, "p": 2}, {"t": 3, "p": 4}]
    assert items[1]["style"]["color"] == "#38bdf8"


def test_per_user(client: TestClient) -> None:
    client.post("/api/auth/login", json=OWNER)
    client.put(URL, json={"items": ITEMS})
    client.cookies.clear()
    client.post("/api/auth/login", json=FRIEND)
    assert client.get(URL).json() == {"items": []}
