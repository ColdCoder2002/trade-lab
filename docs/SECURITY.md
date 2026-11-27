# Security checklist (Phase 4 review, 2026-11-27)

Re-run this list before each phase ends. "OK" = checked in code and covered by a test where noted.

| Area | Check | Status |
|---|---|---|
| Login | Client code checked against the allowlist before Angel is called; failed logins rate-limited per code and IP | OK (`tests/api/test_auth.py`) |
| Secrets | MPIN / TOTP only passed through to Angel; never stored, logged or put in cookies; Angel tokens AES-256-GCM encrypted | OK |
| Secrets in URLs | No key, token, MPIN or TOTP in any URL (POST bodies, headers, cookies only) | OK (`tests/api/test_no_secrets_in_urls.py`) |
| Real orders | Angel wrapper allowlists login / profile / candles / quotes only; order endpoints unreachable | OK (allowlist test) |
| Per-user data | Every paper / journal / watchlist / drawing / alert / auto query scoped by `user_id` | OK (service tests use two users) |
| Cron endpoints | `Authorization: Bearer CRON_SECRET` (32+ chars), constant-time compare | OK |
| Telegram webhook | `X-Telegram-Bot-Api-Secret-Token` (32+ chars), constant-time compare; link codes one-time, 15 minutes | OK (`tests/api/test_alerts.py`) |
| Code execution | Strategies and pattern rules are JSON validated by Pydantic; no `eval` / `exec` | OK |
| Headers | `X-Frame-Options: DENY`, `frame-ancestors 'none'`, `nosniff`, HSTS, Referrer-Policy, Permissions-Policy (`vercel.json`) | OK |
| Dependencies | `pip-audit` and `npm audit --omit=dev --audit-level=high` run in CI; FastAPI 0.165 / Starlette 1.10 and cryptography 50 (2026-11-27 fixes) | OK |
| Backups | Weekly encrypted `pg_dump` (`backup.yml`, needs `BACKUP_DATABASE_URL` + `BACKUP_PASSPHRASE` secrets); restore steps in `docs/BACKUPS.md` | Needs the owner's secrets |
| Logs | Structured logs; no tokens, MPIN, TOTP or Telegram token in log lines | OK |

Not done on purpose (free tier / 2 users): full Content-Security-Policy (Next.js inline scripts and the
browser WebSocket to Angel would need nonces), WAF, and per-endpoint rate limits beyond login.
