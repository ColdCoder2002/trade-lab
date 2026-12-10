"""Read the usage numbers only the GitHub job can see and print them as JSON for
/api/cron/usage-report: GitHub Actions minutes this month, Cloudflare Worker requests
today and the age of the newest database backup. Anything unreadable is left out."""

import json
import math
import os
import sys
import urllib.request
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

GH = "https://api.github.com"


def _get(url: str, headers: dict[str, str], body: bytes | None = None) -> Any:
    if not url.startswith("https://"):
        raise ValueError("https only")
    req = urllib.request.Request(url, data=body, headers=headers)  # noqa: S310
    with urllib.request.urlopen(req, timeout=30) as resp:  # noqa: S310
        return json.load(resp)


def _ts(s: str | None) -> datetime | None:
    return datetime.fromisoformat(s.replace("Z", "+00:00")) if s else None


def _minutes(start: str | None, end: str | None) -> int:
    a, b = _ts(start), _ts(end)
    if a is None or b is None or b <= a:
        return 0
    return max(1, math.ceil((b - a).total_seconds() / 60))  # GitHub rounds each job up


def github_minutes(repo: str, token: str, now: datetime) -> int:
    """Billable-style minutes this month: per job for multi-job runs (CI), per run otherwise."""
    h = {"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json"}
    since = now.strftime("%Y-%m-01")
    total, page = 0, 1
    while True:
        url = f"{GH}/repos/{repo}/actions/runs?created=>={since}&per_page=100&page={page}"
        runs = _get(url, h).get("workflow_runs", [])
        for r in runs:
            if r.get("status") != "completed":
                continue
            if str(r.get("path", "")).endswith("ci.yml"):
                jobs = _get(f"{GH}/repos/{repo}/actions/runs/{r['id']}/jobs", h).get("jobs", [])
                total += sum(_minutes(j.get("started_at"), j.get("completed_at")) for j in jobs)
            else:
                total += _minutes(r.get("run_started_at"), r.get("updated_at"))
        if len(runs) < 100:
            return total
        page += 1


def repo_public(repo: str, token: str) -> bool:
    h = {"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json"}
    return not _get(f"{GH}/repos/{repo}", h).get("private", True)


def backup_age_days(repo: str, token: str, now: datetime) -> float | None:
    h = {"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json"}
    arts = _get(f"{GH}/repos/{repo}/actions/artifacts?name=db-backup&per_page=10", h)
    times = [_ts(a.get("created_at")) for a in arts.get("artifacts", []) if not a.get("expired")]
    newest = max((t for t in times if t), default=None)
    return round((now - newest).total_seconds() / 86400, 1) if newest else None


def cloudflare_today(account: str, token: str, now: datetime) -> int:
    query = (
        "query($a:String!,$d:Date!){viewer{accounts(filter:{accountTag:$a})"
        "{workersInvocationsAdaptive(limit:1000,filter:{date:$d}){sum{requests}}}}}"
    )
    body = json.dumps({"query": query, "variables": {"a": account, "d": now.strftime("%Y-%m-%d")}})
    h = {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}
    data = _get("https://api.cloudflare.com/client/v4/graphql", h, body.encode())
    rows = data["data"]["viewer"]["accounts"][0]["workersInvocationsAdaptive"]
    return sum(int(r["sum"]["requests"]) for r in rows)


def main() -> None:
    now = datetime.now(UTC)
    repo, gh_token = os.environ.get("GITHUB_REPOSITORY", ""), os.environ.get("GH_TOKEN", "")
    cf_account, cf_token = os.environ.get("CF_ACCOUNT_ID", ""), os.environ.get("CF_API_TOKEN", "")
    out: dict[str, float | int] = {}
    if repo and gh_token:
        try:
            if repo_public(repo, gh_token):
                out["github_public"] = 1  # public repos run Actions for free
        except Exception as exc:
            print(f"::warning::repo visibility unreadable: {type(exc).__name__}", file=sys.stderr)
    steps: list[tuple[str, Callable[[], float | int | None], bool]] = [
        ("github_minutes", lambda: github_minutes(repo, gh_token, now), bool(repo and gh_token)),
        ("backup_age_days", lambda: backup_age_days(repo, gh_token, now), bool(repo and gh_token)),
        ("cloudflare_today", lambda: cloudflare_today(cf_account, cf_token, now), bool(cf_token)),
    ]
    for key, read, ready in steps:
        if not ready:
            continue
        try:
            value = read()
        except Exception as exc:  # one broken source must not stop the report
            print(f"::warning::{key} unreadable: {type(exc).__name__}", file=sys.stderr)
            continue
        if value is not None:
            out[key] = value
    print(json.dumps(out))


if __name__ == "__main__":
    main()
