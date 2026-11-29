"""GitHub Actions: start a workflow now (workflow_dispatch) and see whether one was already
started today. Used by the daily kickoff (Vercel Cron), because GitHub's own schedules can start
hours late. The token (repository Actions only) never reaches logs. Never raises."""

import logging
from datetime import date
from typing import Any

import httpx

from backend.core import config

log = logging.getLogger("trade_lab.github")
API = "https://api.github.com"


def _headers(token: str) -> dict[str, str]:
    return {
        "Authorization": f"Bearer {token}",
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "trade-lab",
    }


def dispatched_since(workflow: str, day: date) -> bool | None:
    """Whether a manual / API start of `workflow` exists from `day` (UTC) on; None: unknown."""
    token = config.github_dispatch_token()
    if not token:
        return None
    try:
        res = httpx.get(
            f"{API}/repos/{config.github_repo()}/actions/workflows/{workflow}/runs",
            params={"event": "workflow_dispatch", "created": f">={day.isoformat()}", "per_page": 5},
            headers=_headers(token),
            timeout=8,
        )
    except httpx.HTTPError as exc:
        log.warning("github_runs_failed", extra={"error": type(exc).__name__})
        return None
    if res.status_code != 200:
        log.warning("github_runs_failed", extra={"status": res.status_code})
        return None
    body: Any = res.json()
    return bool(isinstance(body, dict) and body.get("total_count"))


def dispatch(workflow: str, ref: str = "main") -> bool:
    token = config.github_dispatch_token()
    if not token:
        return False
    try:
        res = httpx.post(
            f"{API}/repos/{config.github_repo()}/actions/workflows/{workflow}/dispatches",
            json={"ref": ref},
            headers=_headers(token),
            timeout=8,
        )
    except httpx.HTTPError as exc:
        log.warning("github_dispatch_failed", extra={"error": type(exc).__name__})
        return False
    if res.status_code != 204:
        log.warning("github_dispatch_failed", extra={"status": res.status_code})
        return False
    return True
