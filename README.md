# Trade-Lab

A private NSE trading lab for two users: live and historical market data, a TradingView-style chart terminal, backtesting and paper trading on Angel One SmartAPI data. It never places real orders.

Runs fully serverless on free tiers: Vercel (Next.js + Python functions), Neon Postgres and GitHub Actions.

## Architecture

```
Browser ──► Vercel ── Next.js (app/, components/)
                 └── /api/* ──► FastAPI (backend/) ──► Neon Postgres
                                     │
                                     └──► Angel SmartAPI (login + market data only)

GitHub Actions ──► CI (lint, types, tests, e2e) ──► deploy to Vercel
               └─► cron (calls /api/cron/* with CRON_SECRET): daily candles → Signal Board → Journal,
                   weekly proven stats, monthly instrument master + update checklist issue,
                   nightly storage guard
```

- **Login:** client code + MPIN + TOTP go straight to Angel (`loginByPassword`). Each user uses their own SmartAPI key, asked once and stored encrypted. Only allowlisted client codes may sign in; failed attempts are rate-limited. MPIN and TOTP are never stored or logged.
- **Sessions:** httpOnly, Secure, SameSite cookie (hashed in the DB). Angel tokens are stored AES-256-GCM encrypted.
- **Safety:** the Angel client allowlists login and market-data endpoints; a test proves order, GTT and eDIS endpoints are unreachable. Every query is scoped by `user_id`.
- **Data:** one zlib-compressed series per instrument and interval (integer paise); 1D 15y, 1h 2y, 15m 6m stored; 2h/4h/1W/1M derived.
- **Backtesting (Phase 2):** 60 built-in strategies as validated JSON rules, own pure-Python engine with real charges (dated NSE / SEBI / broker rates) and tax estimates, strategy scan, many-stocks portfolios, saved runs, Signal Board (nightly scored signals) and Signal Journal (forward test). Checked against hand-worked examples in `tests/analytics/backtest/test_hand_checked.py`.

## Repository layout

| Path | What lives there |
|---|---|
| `app/` | Next.js routes only (layout, pages, global CSS) |
| `components/` | UI by area: `layout/`, `auth/`, `markets/`, `instrument/`, `watchlist/`, `common/`, `chart/` (terminal, `drawings/`, `studies/`), `backtest/` (incl. `scan/`, `multi/`), `board/`, `journal/` |
| `lib/` | Framework-free logic with unit tests next to it: API client, formatting, `indicators/`, `drawings/` (85 tools), `backtest/`, `board/`, `journal/` |
| `hooks/` | React hooks (live quotes, market clock) |
| `backend/main.py` | FastAPI app factory |
| `backend/api/` | HTTP layer: `deps.py` (auth, DB, Angel), `routes/` (one router per area) |
| `backend/core/` | Config, crypto, errors, logging, rate limiting |
| `backend/db/` | SQLAlchemy session and models |
| `backend/integrations/` | Angel SmartAPI client (endpoint allowlist, retries) |
| `backend/services/` | Business logic: candles, series, instruments, sessions, audit, calendar, backtests, scan, multi, runs, board, journal, storage, updates |
| `backend/analytics/` | Pure maths: `indicators/`, `strategy/`, `backtest/`, `tax/`, `scoring/` |
| `backend/reference/` | Dated rates and lists: charges, brokers, tax, sessions, corporate actions, last-verified dates |
| `api/index.py` | Vercel entry point (re-exports the FastAPI app) |
| `migrations/` | Alembic migrations |
| `tests/` · `e2e/` | pytest (backend) · Playwright (desktop + mobile, API mocked) |
| `scripts/` · `data/` | Instrument master sync · index member lists |
| `docs/` | `PLAN.md` (roadmap) · `PROGRESS.md` (status, decisions) |

## Local setup

Requirements: Python 3.12, Node 22.

```bash
python -m venv .venv
.venv/Scripts/pip install -r requirements-dev.txt   # macOS/Linux: .venv/bin/pip
npm ci
cp .env.example .env                               # fill in your own values
.venv/Scripts/alembic upgrade head
npm run dev:api                                    # FastAPI on :8000
npm run dev                                        # Next.js on :3000
```

Environment variables (`.env` locally, Vercel and GitHub Secrets in production): `DATABASE_URL`, `ANGEL_API_KEY` (optional: the owner's key until their first login stores it), `ALLOWED_CLIENT_CODES` (first one is the owner), `SESSION_ENC_KEY`, `CRON_SECRET`. Real values never go into git.

## Quality gate

| Check | Command |
|---|---|
| Python lint + format | `ruff check . && ruff format --check .` |
| Python types (strict) | `mypy` |
| Python tests | `pytest` |
| TypeScript types | `npm run typecheck` |
| ESLint (zero warnings) | `npm run lint` |
| Unit tests | `npm test` |
| End-to-end | `npm run build && npm run e2e` |

CI runs all of these on every push; `main` deploys to Vercel only when every job passes. Optional local hooks: `pip install pre-commit && pre-commit install`.

## Dependencies

Python dependencies are locked: edit `requirements.in` / `requirements-dev.in`, then run `pip-compile` to regenerate the pinned `requirements*.txt`. npm uses `package-lock.json`. Dependabot opens weekly update PRs.

## Conventions

- Money is `Decimal` (integer paise in storage); times are IST (`Asia/Kolkata`) with the NSE holiday calendar.
- Nothing sensitive in URLs; secrets only in POST bodies, headers or cookies.
- Every feature ships with tests.
