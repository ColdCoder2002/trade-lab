import re

from api.index import app

SENSITIVE = re.compile(r"mpin|totp|password|token|secret|key|jwt", re.IGNORECASE)


def test_no_sensitive_query_or_path_params() -> None:
    schema = app.openapi()
    for path, ops in schema["paths"].items():
        assert not SENSITIVE.search(path), path
        for op in ops.values():
            for param in op.get("parameters", []):
                if param["in"] in ("query", "path"):
                    assert not SENSITIVE.search(param["name"]), (path, param["name"])


def test_login_only_accepts_post() -> None:
    ops = app.openapi()["paths"]["/api/auth/login"]
    assert set(ops) == {"post"}
