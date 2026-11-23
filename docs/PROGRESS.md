# Progress

| Phase | Status |
|---|---|
| Planning | ✅ Done (2026-11-23) |
| 0 Demo (single stock, deployed) | ✅ Done (2026-11-23) |
| 1 Foundation + Data | ⏳ Next |
| 2 Backtesting | — |
| 3 Paper trading | — |
| 4 Hardening + Patterns | — |
| 5 F&O | — |

## Live
- App: https://trade-lab-nse.vercel.app (API docs: /api/docs, health: /api/health)
- Repo: https://github.com/ColdCoder2002/trade-lab (private)
- Vercel project `trade-lab-nse` (team `alpha-centauri3`), functions pinned to `sin1` (Singapore, next to Neon)
- Neon `neon-bisque-harbor` (ap-southeast-1), Alembic head `0003`
- Cron: GitHub Actions `daily-candles.yml` Mon-Fri 16:30 IST; CI: `ci.yml` on every push/PR

## Phase 0 delivered
- Login: client code + MPIN + TOTP → Angel `loginByPassword`; allowlist checked before calling Angel; failed attempts rate-limited (5/client, 20/IP per 15 min, DB-backed); MPIN/TOTP never stored or logged; Angel tokens AES-256-GCM encrypted; session cookie httpOnly/Secure/SameSite=Lax, hashed in DB.
- Angel client: own thin httpx client with an endpoint allowlist (login, profile, candles, quote); tests prove order/GTT/eDIS endpoints are unreachable.
- RELIANCE 5y daily candles: Angel → Neon (`candles`, Numeric) with incremental sync; candlestick chart (Lightweight Charts v5).
- Live price: `/api/quote` polled every 3s during market hours while the tab is visible; today's candle updates live.
- Backtest: EMA 20/50 crossover, long only, next-day-open fills, ₹1,00,000, no charges yet; result card + EMA lines + buy/sell markers.
- Cron: `/api/cron/update-candles` protected by `CRON_SECRET` header; uses only the owner's (first allowlisted code) session of the day, otherwise skips.
- Quality: ruff + mypy strict + pytest (81), tsc + eslint + vitest (7) + build; CI green.

## Decisions made in Phase 0
- Angel publisher login (redirect) works only for old API keys → switched to MPIN + TOTP login (CLAUDE.md updated).
- Nothing sensitive in any URL, ever (test guards API routes).
- Live prices by polling, not browser WebSocket (WebSocket would need tokens in the URL). Tick-level relay is in the backlog.
- Owner-only for now; friend joins later with per-user API keys (Phase 6 backlog).
- Data design for ~2000 stocks (on-demand, compact storage, 1W/1M from daily) recorded in Phase 1.
- UI polish waits until data, indicators and default backtests exist.

## Secrets (names only; values never in git or chat)
- Vercel (Sensitive, Production + Preview): `DATABASE_URL` (+ Neon vars), `ANGEL_API_KEY`, `ALLOWED_CLIENT_CODES` (first = owner), `SESSION_ENC_KEY`, `CRON_SECRET`
- GitHub Actions: `CRON_SECRET`
- Local `.env` (gitignored): `DATABASE_URL_UNPOOLED` for running migrations

## Environment (owner PC)
- Node 22.19, Python 3.12.10 (`.venv`), Git 2.51, GitHub CLI (`ColdCoder2002`), Vercel CLI (`coldcoder2002`)
- Run Vitest from `D:\Trade-Lab` (uppercase drive); lowercase `d:` breaks Vite module loading on Windows.
- Migrations: `.venv/Scripts/alembic upgrade head` (reads `.env`).

## Known limits / follow-ups
- CI does not gate deploys yet (Vercel deploys in parallel) → first item of Phase 1.
- No NSE holiday calendar yet: polling/cron run on holidays (harmless).
- GitHub disables scheduled workflows after 60 days without commits.
- Vercel Hobby keeps runtime logs only ~30 min.

## Pending reminders
- Owner to enable 2FA on GitHub + Vercel (secrets live there now; do it soon, at the latest before Phase 4).

## Notes
- Commits show only the owner (no AI attribution); comments short and plain.
- Credentials go only in `.env` (local), Vercel env or GitHub Secrets.
