# Trade-Lab: instructions for Claude

Private, production-grade NSE trading lab for 2 users (owner + 1 friend). Budget: ₹0, no credit card.
Full blueprint: `docs/PLAN.md`. Current status: `docs/PROGRESS.md`. **Read both before any work.**

## How we work (token-efficient)
- One phase per chat. The user starts a chat with "Phase N shuru karo".
- Do only the current phase's checklist. Any new idea goes to **Phase 10 backlog** in `docs/PLAN.md`; never build it mid-phase.
- Whenever you add something the user did not explicitly ask for, tell them **what, why and the use case**.
- **Step-by-step:** after each major step, explain what was done and wait for the user to say "done" before moving on.
- End of phase: all tests green → update `docs/PROGRESS.md` → git commit.
- User speaks Hinglish, so reply in Hinglish. Code, comments and docs stay in English.

## Stack (decided 2026-11-23: serverless, nothing runs on the owner's PC)
- Hosting: **Vercel** (Hobby, free): Next.js frontend + Python (FastAPI) serverless functions under `/api`
- DB: **Supabase Postgres** (free, Mumbai, via its transaction pooler; moved from Neon on 2026-12-10 after Neon's compute quota ran out)
- Scheduled jobs: **GitHub Actions** cron (daily data update, 1-min-candle reconciliation of paper orders, pattern scan, 1D strategy runs, Telegram alerts)
- Live data: Angel SmartAPI WebSocket V2 **directly from the browser** using the user's own feed token (plan B: tiny relay if browser connect fails)
- Frontend: Next.js (App Router) + TypeScript strict + Tailwind + shadcn/ui + Framer Motion + TradingView Lightweight Charts + TanStack Query
- Backend: Python 3.12 + FastAPI + SQLAlchemy 2 + Alembic + Pydantic v2 + `smartapi-python`
- Analytics: own pure-Python indicators + backtest engine (no pandas, decided 2026-11-24); py_vollib (Phase 5) only if it bundles small
- Local tools: Python 3.12, Node 22, Git, GitHub CLI (`gh`), Vercel CLI (`vercel`). No Docker.

## Auth
Login form (client code + MPIN + TOTP) → check the client code against an allowlist (owner + friend) **before** calling Angel → Angel `loginByPassword` → app session cookie (httpOnly, Secure, SameSite) that expires with the Angel session. Failed attempts are rate-limited per client code and IP. There are no app passwords. (Angel publisher login with redirect works only for old API keys, so it was dropped on 2026-11-23.)

## Non-negotiable rules
1. **Secrets:** never in git or logs. Local `.env` (gitignored) + `.env.example`; production secrets go in Vercel env + GitHub Secrets. MPIN and TOTP are only passed through to Angel at login; they are never stored, logged or put in cookies. Angel session tokens are stored **AES-256-GCM encrypted**. Only the owner may opt into auto-login (TOTP secret in GitHub Secrets).
2. **No real orders, ever.** The Angel wrapper allowlists only login/market-data endpoints; a test asserts that order/modify/cancel endpoints are unreachable.
3. **Per-user isolation:** every query is scoped by `user_id`, with tests. The friend's background work uses only the friend's session (reconciled on their next login).
4. **No arbitrary code execution:** custom strategies are JSON rules validated by Pydantic; never `eval`/`exec`.
5. **Quality gate:** ruff + mypy strict + pytest; eslint + tsc + vitest + Playwright. CI green before deploy. Every feature ships with tests.
6. **Errors:** typed API errors, friendly UI messages, structured logs, retry/backoff and rate-limit respect for Angel.
7. **Money and time:** Decimal for prices/P&L; IST (Asia/Kolkata); NSE holiday calendar.
8. Stay inside the free tiers: Vercel Hobby (personal, non-commercial), Supabase 500 MB + egress, GitHub Actions minutes. A nightly Telegram usage report shows each one against its limit.
