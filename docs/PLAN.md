# Trade-Lab: Master Plan

## Goal
A free, secure, automated web app (works even when the owner's PC is off) where 2 users can: view NSE live + historical data, backtest strategies (default + no-code custom), paper-trade stocks, scan candlestick patterns, and paper-trade F&O/index. Animated, dynamic UI.

## Architecture
```
User/Friend browser ──► Vercel (Next.js UI + Python API) ──► Neon Postgres
        │                                                      ▲
        └── live ticks: browser ◄── Angel WebSocket            │
                                                               │
        GitHub Actions (cron) ─────────────────────────────────┘
          daily 1D data · paper-order reconciliation (1-min candles) · patterns · alerts
```
- Login = client code + MPIN + TOTP sent to Angel (`loginByPassword`); only allowlisted client codes are accepted. MPIN/TOTP are never stored.
- Each user's data comes via **their own** Angel session.
- Paper orders placed while the app is closed are filled after market by replaying that day's 1-min candles.

## Additions beyond the user's ask (what / why / use case)
| Added | Why | Use case |
|---|---|---|
| Vercel | Free hosting, no card, zero server upkeep | App online 24x7 even with the PC off |
| Neon Postgres | Free managed DB | Stores data, trades and strategies safely |
| GitHub Actions cron | Free scheduler | Daily updates, alerts, order checks run automatically |
| Login with Angel credentials | No separate passwords; Angel 2FA | Each person signs in with their own Angel account |
| Client-code allowlist | Otherwise any Angel user could sign in | Only owner + friend get in |
| Encrypted session tokens | Tokens can trade on Angel | A DB leak exposes nothing usable |
| Order-endpoint blocklist | App is paper-only | Even a bug can't place a real order |
| 1-min candle reconciliation | No always-on server | SL/target fills are correct even if the app was closed |
| Audit log | Accountability | See who did what, and when |
| CI (GitHub Actions) | Catch bugs before users do | Deploy only when tests pass |
| Alembic migrations | Safe schema changes | Add features later without data loss |
| Telegram alerts | Notifications outside the app | Pattern found / SL hit while away |
| No-code strategy builder | User Python on a server is unsafe | Build rule-based strategies safely |
| NSE holiday calendar | Market-aware jobs | Jobs skip holidays |

## Phase 0: DEMO (single stock, end to end, deployed) ✅ done 2026-11-23
Goal: prove every risky piece works before building the full app.
- [x] GitHub private repo + Vercel project + Neon DB connected
- [x] Login with Angel (client code + MPIN + TOTP) + allowlist + rate limit, deployed on Vercel
- [x] One stock (RELIANCE): 5y 1D candles from Angel → Neon → chart in the UI
- [x] Live price for that stock (3s polling via our API; browser WebSocket needs tokens in the URL, rejected)
- [x] One backtest: EMA 20/50 crossover with a basic result card
- [x] One GitHub Actions cron job: daily candle update for that stock
- [x] Basic CI (lint + tests) and a small animated UI to judge the look and feel
- **Done when:** owner + friend can log in from their phones, see the chart, live price and backtest, with the PC off. Then go to Phase 1.

## Phase 1: Foundation + Data + Live feed (full)
- [x] CI-gated deploys: deploy from GitHub Actions only after CI is green (Vercel token in GitHub Secrets), so a failing build never reaches production
- [x] Production project structure, Alembic, encryption, audit log, rate limits, full test setup (Playwright)
- [x] ESLint: stay on 9.39 (latest 9) with zero warnings allowed; v10 waits until eslint-config-next's plugins support it. Angel `AB1021` / 429 / 403 "access rate" are retried and never count as a failed login
- [ ] Instrument master sync + stock search; NSE holiday calendar
- [ ] Ticker tape (requested 2026-11-23): scrolling strip under the navbar with live prices of the user's recently searched stocks (saved per user in DB), batched quote call
- [ ] Watchlists; 5y 1D downloader for Nifty 50 / custom lists (chunked, resumable), nightly cron
- [ ] Live watchlist ticker; full chart page (indicators overlay, timeframes)
- [x] Animated home page + navbar (requested 2026-11-23): landing/dashboard with nav to Watchlist, Charts, Backtest, Paper (later phases shown as "soon"); built early so new pages plug into it
- [ ] Polished animated UI shell (dark/light, responsive, mobile-friendly). User wants the real UI work only after data, indicators and default backtests exist; keep UI minimal until then.
- Data design (decided 2026-11-23, built for backtesting up to ~2000 stocks on the free tier):
  - Instrument master (all NSE symbols + tokens) stored up front for search.
  - Daily candles fetched **on demand** the first time a stock is used (one Angel call covers 5y), then cached; Nifty 50/500 can be preloaded by the nightly cron.
  - Compact storage: one compressed series per stock (prices as integer paise, so Decimal-exact), ~20-30 KB/stock, ~50 MB for 2000 stocks. Replaces the Phase 0 row-per-day table.
  - 1W / 1M candles derived from daily on the fly (no extra storage or Angel calls); 15m / 1h stored for a shorter window or fetched on demand; 4h built from 1h.
  - Nightly cron updates only cached stocks (1 new day each).
  - Angel limits for getCandleData: 3/sec, 180/min, 5000/hour per client code (no daily cap found). Throttle to ~2/sec and treat `AB1021` "Too many requests" as retryable with backoff (false positives reported in 2026).
- **Done when:** both users browse many stocks with live prices and 5y charts; CI green.

## Phase 2: Backtesting
- [ ] Indicators (EMA, SMA, RSI, MACD, Supertrend, Bollinger, ATR, VWAP)
- [ ] Default strategies: EMA crossover, RSI reversal, MACD, Supertrend, Bollinger breakout
- [ ] No-code strategy builder (JSON rules); save/edit/clone per user
- [ ] Engine: capital, sizing, charges, SL/target; multi-stock; compare runs
- [ ] Animated report: equity curve, drawdown, win rate, CAGR, Sharpe, trades on chart
- **Done when:** results match hand-checked samples.

## Phase 3: Stocks paper trading
- [ ] Virtual wallet per user (reset option)
- [ ] Orders: market, limit, SL, SL-M, target/bracket; intraday vs delivery
- [ ] Live fills while the app is open; after-market 1-min reconciliation via cron
- [ ] Positions, holdings, order/trade book, live P&L, charges
- [ ] 1D strategy auto paper-trade (daily cron) with a kill switch; Telegram notifications
- **Done when:** manual and strategy trades fill correctly; P&L reconciles.

## Phase 4: Hardening + Candlestick patterns
- [ ] Security review, dependency audit, backups (Neon branch/pg_dump via cron), health page
- [ ] Pattern scanner (~60 patterns) on 1D candles, nightly cron + on demand
- [ ] Screener UI, patterns on charts, alerts; patterns as strategy conditions
- **Done when:** pattern alerts fire daily; security checklist passes.

## Phase 5: F&O + Index paper trading
- [ ] Index live data; option chain (LTP, OI where available), expiries, lot sizes
- [ ] Futures/options paper orders, approximate margin, expiry settlement
- [ ] Greeks/IV, payoff diagram, multi-leg builder
- **Done when:** multi-leg F&O paper trades work end to end, including expiry.

## Phase 6: Backlog (user's future ideas; don't build early)
- Intraday auto-strategies with the app closed (needs a paid/always-on server)
- Chart tools (approved 2026-11-23, target: with the Phase 1 chart page):
  - Main chart (Lightweight Charts): our indicators + basic drawing tools (trendline, horizontal line), saved per user; shows our backtest/paper trades.
  - Separate "Pro chart" tab: free TradingView embed widget with its full indicators/drawing toolbar (TradingView's data; our trades are not shown there).
- Tick-by-tick live prices via a small WebSocket relay (e.g. Cloudflare Workers free) if 3s polling is not enough. Discussed 2026-11-23, not approved yet.
- Per-user Angel API keys ("2 lock-key"), needed before the friend joins (decided 2026-11-23: owner-only until then):
  - Each user creates their own SmartAPI app/key; asked once on first login (POST body), stored AES-256-GCM encrypted per user; "Change API key" option.
  - Daily login stays client code + MPIN + TOTP. Owner's key moves from Vercel env to the DB; cron uses the owner's stored key.
  - Never share Angel credentials between users.
- _(add ideas here)_

## Known limits
- Zero-bug guarantees are impossible; the tests and CI gate keep bugs low.
- Live prices stream only while the app is open. Intraday auto-trading with the app closed isn't possible on free tiers.
- Each user logs in via Angel once a day (sessions expire daily).
- F&O margin is approximate (not exact SPAN).
