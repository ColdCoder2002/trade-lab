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

## Phase 1: Foundation + Data + Live feed (full) ✅ done 2026-11-23
- [x] CI-gated deploys: deploy from GitHub Actions only after CI is green (Vercel token in GitHub Secrets), so a failing build never reaches production
- [x] Production project structure, Alembic, encryption, audit log, rate limits, full test setup (Playwright)
- [x] ESLint: stay on 9.39 (latest 9) with zero warnings allowed; v10 waits until eslint-config-next's plugins support it. Angel `AB1021` / 429 / 403 "access rate" are retried and never count as a failed login
- Steps 5-10 (agreed 2026-11-23; replaces the earlier "~2000 stocks" design):
  - [x] 5. Instrument master (all NSE EQ + indices) + index lists (Nifty 50/Next 50/Midcap 100/500 + sector indices, from niftyindices.com CSVs in `data/indices/`) + NSE holiday calendar + search API
  - [x] 6. Compact candle storage (one compressed blob per stock+interval, integer paise) + timeframes; stocks outside the preload set fetched on demand when searched
  - [x] 7. Bulk loader (GitHub Actions, chunked, resumable) preloads Nifty 500 + sector members + indices; nightly update
  - [x] 8. Batched live quotes (50 per Angel call) + Markets home (indices strip, sectors, gainers/losers, heatmap)
  - [x] 9. Stock page: simple chart (ranges 1D 1W 1M 3M 6M 1Y 3Y 5Y under the chart) + [⛶] Pro chart (TradingView-like: candles, volume, intervals 15m 1h 2h 4h 1D 1W 1M, indicators, OHLC legend) + search UI (Ctrl+K)
  - [x] 10. Sector + index pages, ticker tape (recently searched stocks), UI polish (Groww + Angel + Zerodha + TradingView feel)
- [x] Watchlists (10 lists x 50 symbols, live prices, reorder, star on stock pages); ticker tape of recent views
- [x] Dark/light toggle, final responsive pass (mobile bottom tabs, compact navbar, phone-friendly pro chart toolbar)
- [x] Weighted Nifty 50 heatmap (treemap by index weight, grouped by industry; requested 2026-11-23). Full 50-stock free-float weights (as of 2026-11-18, provided by the owner) in `backend/services/weights.py`; live weights drift with price
- [x] Pro chart: TradingView-style layout (left drawing rail, interval bar, bottom bar with IST clock and %/log/auto price scale, go-to-latest); every candle size loads its full stored history (no range buttons)
- [x] Chart tools (from backlog): horizontal + trend lines saved per user and symbol; "TradingView ↗" link in the pro chart (TradingView's free embed widget refuses NSE symbols: "only available on TradingView", so we link out)
- Data design (updated 2026-11-23):
  - Preload set: Nifty 500 ∪ sector/broad index members (~510 stocks) + ~20 indices. Everything else is fetched the first time it is opened.
  - History kept: 1D 5y; 1h 2y; 15m 6 months. Derived on the fly: 2h/4h from 1h, 1W/1M from 1D. 8h dropped (NSE session is 6h15m, so 8h = 1D). 1Y/3Y/5Y are chart ranges, not candle sizes.
  - Storage: one zlib-compressed series per (stock, interval), prices as integer paise (Decimal-exact). ~35-40 MB total on Neon.
  - Nightly: 1D + 15m per cached stock (2 calls); 1h rebuilt from the new 15m candles.
  - Angel limits for getCandleData: 3/sec, 180/min, 5000/hour; max days per call 15m 200, 1h 400, 1D 2000. Throttle to ~2/sec; `AB1021` retried with backoff.
  - Data needs the owner's Angel session of the day (owner logs in once a day).
- **Done when:** both users browse many stocks with live prices and 5y charts; CI green.

### Chart terminal ✅ done 2026-11-24 (added before Phase 2 steps 2-6)
Owner's request: every chart feature now, TradingView-like. Lightweight Charts has no drawing tools, so we build our own engine (canvas primitive, hit-testing, drag handles, per-drawing settings) and a generic drawings schema (kind + points + style + text, Pydantic-validated). Deploy after each batch. TradingView-only content tools (Tweet, Idea, Image) are skipped.
- [x] Batch 1 (done 2026-11-24): drawing engine (select, drag handles, magnet, lock/hide/remove all, undo, stay-in-drawing mode, keyboard shortcuts) + TradingView-style colour picker (palette, opacity, thickness, line style) + floating style toolbar + Lines (Trend Line, Ray, Info Line, Extended Line, Trend Angle, Horizontal Line, Horizontal Ray, Vertical Line, Cross Line) + right panel (Watchlist, Layout)
- [x] Batch 2 (done 2026-11-24): Channels (Parallel, Regression Trend, Flat Top/Bottom, Disjoint) + Pitchforks (Pitchfork, Schiff, Modified Schiff, Inside) + Fibonacci (Retracement, Trend-Based Extension, Channel, Time Zone, Speed Resistance Fan, Trend-Based Time, Circles, Spiral, Speed Resistance Arcs, Wedge, Pitchfan)
- [x] Batch 3 (done 2026-11-24): Shapes (Rectangle, Rotated Rectangle, Path, Circle, Ellipse, Polyline, Triangle, Arc, Curve, Double Curve) + Brush, Highlighter + Arrows + Text, Anchored Text, Note, Price Note, Callout, Price Label, Signpost, Flag + emoji/icons
- [x] Batch 4 (done 2026-11-24): Projection (Long Position, Short Position with R:R, Forecast, Bars Pattern, Ghost Feed, Projection) + Measurer (Price Range, Date Range, Date and Price Range) + ruler + zoom tool
- [x] Batch 5 (done 2026-11-24): Volume-based (Anchored VWAP, Fixed Range Volume Profile) + Gann (Box, Square Fixed, Square, Fan) + Patterns (XABCD, Cypher, Head and Shoulders, ABCD, Triangle, Three Drives, Elliott waves) + Cycles (Cyclic Lines, Time Cycles, Sine Line) + object tree

## Phase 2: Backtesting
Decisions (2026-11-24): own pure-Python engine (no pandas: small Vercel bundle, Decimal-exact money, hand-checkable); timeframes 1D, 1W, 1h, 15m (1h/15m = intraday mode, square-off 15:15, intraday charges); shorting only in intraday mode (delivery is long only, like NSE cash).
- [x] 1. Indicators (EMA, SMA, RSI, MACD, Supertrend, Bollinger, ATR, VWAP) in Python with hand-checked tests; MACD, Supertrend, ATR also in TS for the pro chart
- [x] 1b. Pro chart indicators like TradingView (requested 2026-11-24): "ƒx Indicators" dialog with search (initials match, "/" shortcut), 33 indicators, each with Inputs / Style (colour + opacity, width, line style, levels, background) / Visibility (per candle size) settings, Defaults (reset / save as default), legend with values + hide / settings / remove / move pane; layout remembered in the browser
- [x] 2. (done 2026-11-24) Strategy rules as JSON (Pydantic): conditions, crosses, AND/OR; 50-60 world-known default strategies (requested 2026-11-24: MA/EMA crosses, golden cross, RSI, MACD, Supertrend, Bollinger, Donchian/Turtle, Keltner, PSAR, ADX, Stochastic, CCI, Williams %R, MFI, Ichimoku, VWAP, ORB...) written in the same JSON; backend indicators expanded to ~25, each with hand-checked tests. Push + deploy only after all tests pass; owner then lists small follow-up additions
- [ ] 3. Engine: capital, sizing (all-in, fixed qty, fixed ₹, % equity, risk-based), Angel One charges (editable), SL/target (% or ATR), next-bar-open fills, gap fills, SL wins if SL and target hit in one bar
- [ ] 4. DB + API: saved strategies per user (save/edit/clone), saved runs, single + multi-stock runs, compare runs
- [ ] 5. UI: `/backtest` page with strategy picker, no-code builder, animated report (equity curve, drawdown, win rate, CAGR, Sharpe, trades on chart, trade list), compare view; quick card on stock pages
- [ ] 6. Validate against hand-calculated samples; tests; docs; commit
- **Done when:** results match hand-checked samples.

## Phase 3: Stocks paper trading
- [ ] Virtual wallet per user (reset option)
- [ ] Orders: market, limit, SL, SL-M, target/bracket; intraday vs delivery
- [ ] Live fills while the app is open; after-market 1-min reconciliation via cron
- [ ] Positions, holdings, order/trade book, live P&L, charges
- [ ] Broker-style Buy/Sell order ticket (requested 2026-11-23): qty, market/limit/SL/SL-M, target + stop-loss, intraday/delivery, margin/charges preview; from stock page, watchlist and pro chart
- [ ] Trading on the chart (requested 2026-11-23, like the owner's TradingView screenshot): entry, target and SL drawn as labelled lines with qty and live P&L in ₹; drag a line to modify the order, ✕ to cancel; filled positions show average price and running P&L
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
- TradingView Advanced Charts library (free, needs an application to TradingView): full TradingView UI on our own Angel data via a datafeed. Only if approved; until then our Lightweight Charts pro chart + link-out.
- Sector index weights for their heatmaps (currently equal weight), if a reliable source is found.
- Tick-by-tick live prices via a small WebSocket relay (e.g. Cloudflare Workers free) if 3s polling is not enough. Discussed 2026-11-23, not approved yet.
- Per-user Angel API keys ("2 lock-key"), needed before the friend joins (decided 2026-11-23: owner-only until then):
  - Each user creates their own SmartAPI app/key; asked once on first login (POST body), stored AES-256-GCM encrypted per user; "Change API key" option.
  - Daily login stays client code + MPIN + TOTP. Owner's key moves from Vercel env to the DB; cron uses the owner's stored key.
  - Never share Angel credentials between users.
- Chart terminal follow-ups: per-cell indicator layouts in multi-chart mode (now one shared layout), watchlist/object tree panels on phones, chart layout synced across devices.
- More chart indicators (Ichimoku, pivots, ZigZag, Connors RSI, etc.) and syncing the chart indicator layout across devices (now saved per browser).
- _(add ideas here)_

## Known limits
- Zero-bug guarantees are impossible; the tests and CI gate keep bugs low.
- Live prices stream only while the app is open. Intraday auto-trading with the app closed isn't possible on free tiers.
- Each user logs in via Angel once a day (sessions expire daily).
- F&O margin is approximate (not exact SPAN).
