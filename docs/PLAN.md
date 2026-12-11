# Trade-Lab: Master Plan

## Goal
A free, secure, automated web app (works even when the owner's PC is off) where 2 users can: view NSE live + historical data, backtest strategies (default + no-code custom), paper-trade stocks, scan candlestick patterns, and paper-trade F&O/index. Animated, dynamic UI.

## Architecture
```
User/Friend browser ──► Vercel (Next.js UI + Python API) ──► Supabase Postgres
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
| Supabase Postgres (was Neon until 2026-12-10) | Free managed DB | Stores data, trades and strategies safely |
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
- Backtest settings agreed 2026-11-24 (owner's spec, personal use: no free/paid tiers, every feature on; spec followed for logic, engine stays Python):
- [x] 3. (done 2026-11-24) Engine + basic `/backtest` page + 15y daily data + storage guard
  - First: move step 2 modules into the package layout ("Code structure" below) and move tests into mirrored folders; no behaviour change, all tests green
  - Code: `backend/analytics/backtest/` (`types.py`, `run.py`, `fills.py`, `trailing.py`, `sizing.py`, `charges.py`, `metrics.py`); the old EMA-only `backtest.py` and its route are replaced
  - Loop per bar: fill the pending order at this bar's open (gap aware) → check SL / target / trailing inside the bar (also on the entry bar) → read the signal at the close (no look-ahead) → equity = cash + qty x close
  - Fills (long; short mirrored): open beyond SL / target → fill at the open; else at the level. SL and target in one bar → OHLC path rule (open nearer the high = high first) or "conservative" (SL first); ambiguous trades counted, best / worst range shown. Precise mode resolves the path from stored 1h (2y) / 15m (6mo) candles inside a daily bar. Slippage (default 0.05%) on market, SL-M and gap fills, not on target (limit) fills. Signal exit fills next open, after any intrabar SL
  - Exit reasons: SIGNAL, SL, TARGET, TRAILING_SL, TIME, SQUAREOFF, END_OF_DATA
  - Trailing SL (defaults per strategy, user can override): % (5%; intraday 1%), points, ATR k x ATR(n) (2 x ATR 14), indicator exit (close below EMA N, next open), indicator level (Supertrend / PSAR line as the stop), step (every +X% lift SL by Y%), breakeven at +X% (optionally entry + charges). Options: activation after +X% profit, trail from highest high or highest close. Check the old SL first, then trail; SL only moves in the trade's favour
  - Sizing: 100% capital, fixed qty, fixed ₹, % of capital, risk-based (qty = floor(capital x risk% / (entry - SL)), needs an SL); always capped by cash; fixed capital or compounding
  - Products: CNC (1D/1W, long only) and MIS (1h/15m, long + short, square-off 15:15). MTF in step 4
  - Charges: broker profiles (discount ₹20/order, zero delivery brokerage, full-service 0.3%, custom) + rate tables with `effective_from` dates (brokerage, STT, stamp duty, exchange, SEBI, GST 18%, DP charge per scrip per sell day); contract-note rounding (STT and stamp to the rupee, the rest to paise); each charge shown separately
  - Extras: cooldown bars after an SL, max holding bars (time exit), split / bonus gap detection (warns; adjustment table), benchmarks (stock buy & hold + Nifty 50), train / test split 70/30
  - Setup defaults (changed 2026-11-24, owner): capital ₹1,00,000, compounding off, period 1Y / 3Y / 5Y / 10Y / 15Y / custom; stop-loss, target, trailing and breakeven all start off (prefilled with the strategy's suggested values, else SL 4%, target 10%, trail 3 x ATR(14) from +5%, breakeven +3%); a strategy's own risk is never applied by itself: the report shows "This strategy suggests ..." with "Run again with them"; slippage 0.05%, accuracy Realistic
  - Report: gross / after charges, return, CAGR, max drawdown, win rate, profit factor, avg win / loss, expectancy, Sharpe, Sortino, Calmar, exposure, avg holding, longest losing streak, total charges, benchmarks; equity + drawdown, trades on chart, full trade list with exit reasons
  - Basic `/backtest` page (all 60 strategies, setup form, report); polished in step 5
  - Data: 1D history 5y → 15y for the preload set (Angel 2000 days per call, ~2-3 calls per stock, ~+16 MB)
  - Storage guard (see "Data and storage budget"); no-look-ahead test (truncated data gives identical earlier signals)
- [x] 3b. (done 2026-11-24) Before step 4 (agreed 2026-11-24)
  - Strategy scan: "Run all strategies on <stock>" from `/backtest`, new tab `/backtest/scan?symbol=X`, sent in batches of ~10 with a progress bar (Vercel time limit). Ranked list (best return first); row: return, CAGR, trades, win rate, max drawdown, profit factor, after-tax; dropdown: wins / losses, best / worst trade, hold avg / max / min, exit reasons, charges, tax, "Open full report". Filters: min trades (default 5), win rate, max drawdown, max profit / loss trade, hold min / max, category, timeframe, profitable only; sort by any column. Same capital / broker / slippage for all. Buy & hold row; train / test column (ranked on the first 70%, last 30% shown). Intraday strategies in their own section. Results kept in the browser.
  - Update checklist: `docs/UPDATES-CHECKLIST.md` (what, where, when, code location, what to tell Claude) for broker charges, statutory charges, tax rates (Budget 1 Feb), NSE holidays (Dec), index changes (Mar / Sep), corporate actions, SmartAPI changes, free-tier limits. Monthly GitHub Actions job opens a GitHub Issue checklist (email / app notification) with automatic checks (next year's holidays missing, DB size, stale rate tables) and dated reminders; `/system` card "last verified N days ago" (amber after 30). Telegram copy in Phase 3.
- [ ] 4. DB + API: saved runs, multi-stock, Signal Board v1 + Signal Journal (slimmed 2026-11-24: MTF, parameter optimizer and compare moved after Phase 3)
  - Split into sub-steps (2026-11-24): [x] 4a saved runs + run cache + CSV + own broker charges · [x] 4b multi-stock runs · [x] 4c Signal Board v1 · [x] 4d Signal Journal
  - Multi-stock runs use dated index snapshots where available (survivorship bias); otherwise the report warns that today's list flatters old results
  - Saved runs per user (custom strategies moved to Phase 6 on 2026-11-24)
  - Saved runs: settings, data version (last candle), config versions, metrics, trades, downsampled equity; cache key = hash(symbol + strategy version + params + range + capital + config versions + data version); unsaved runs expire after 30 days; notes and tags; CSV export
  - Custom broker profile per user (DB)
  - Multi-stock runs (Nifty 50 / sector / watchlist / Nifty 500): stored stocks direct, others downloaded for the run and not stored; portfolio modes: equal capital per stock, or shared capital with max N open positions; heavy runs go to GitHub Actions (Vercel limit 60s)
  - Compare up to 4 runs (overlaid equity); strategy leaderboard (all strategies on one stock); parameter optimizer (grid + heatmap) with walk-forward / out-of-sample check
  - After-tax view (estimate; built early on 2026-11-24, step 4 keeps refinements such as FIFO for partial exits): FIFO lots, >12 months = LTCG, STCG 20% / LTCG 12.5% above ₹1.25L per FY from 23 Jul 2024 (before: 15% / 10% above ₹1L), 4% cess, STT not deductible, set-off (STCL → STCG + LTCG, LTCL → LTCG), 8-year carry-forward, intraday = speculative at slab rate (speculative losses only against speculative gains), per-FY table; rate tables with `effective_from`
  - MTF (default 4x, editable): daily interest, equity net of the borrowed amount, forced exit when margin runs out
  - Signal Board v1 (see "Signal Board")
- [x] 5. (done 2026-11-25) UI polish: animated report (count-up headline numbers, staggered cards), monthly returns heatmap (report tab "Monthly"); quick backtest card replaced by the "Backtest it" button (2026-11-24); no-code strategy builder moved to Phase 6 and compare view to after Phase 3 (owner, 2026-11-24)
- [x] 6. (done 2026-11-25) Validate against hand-calculated samples (`tests/analytics/backtest/test_hand_checked.py`: charges of a buy and a sell, a full signal trade with net P&L and tax, stop / gap / target fills, buy & hold share count, drawdown; plus the hand-checked indicator tests); tests; docs; commit
- **Done when:** results match hand-checked samples.

### Signal Board (approved 2026-11-24; built in three versions)
Every morning, without doing anything: Nifty 500 ranked by buy evidence (most at the top), plus a bearish board for exits.
- Nightly scan (GitHub Actions, right after the daily data job, trading days only) on stored data: no extra Angel calls, no extra candle storage; only results are saved (~200 KB/day, 90 days kept)
- Score 0-100, not a plain count: categories agreeing (trend, momentum, mean reversion, breakout, volume, patterns), weighted by how each strategy did on that stock over 15y ("proven", refreshed weekly on Sundays), fresh signals weigh more than old ones
- Pattern states: Forming (partly built) → Confirmed (completed at the close) → Triggered (next bar breaks the pattern high = entry)
- Paper positions are manual (owner decision 2026-11-24): the board highlights Triggered signals (score ≥ 70, editable) and a one-click "Paper buy" opens a prefilled ticket (qty from step 3 sizing, strategy SL / target / trailing) that the user confirms; nothing is placed automatically. Guard rails on confirm: max 10 open, max 3 per sector, no duplicates; per-user settings and wallet
- Ready in the app by ~08:45 IST; Telegram top 10 from Phase 3
- Board shows a note that signals are not a guarantee; paper only
- v1 (Phase 2 step 4): strategies only, score, ranking, proven stats. v2 (Phase 3): one-click paper buy from the board, Telegram. v3 (Phase 4): candlestick patterns + screener in the score

### Signal Journal (approved 2026-11-24; with Signal Board v1)
The 1 to 1.5 year forward test of the system, and the proof needed before any SaaS.
- Every morning the board's top suggestions (about top 20 bullish + top 10 bearish) are saved: date, stock, score, strategies agreeing, signal close, entry = next open, strategy SL / target, market mood, strategy and score versions
- The nightly job fills results after 5 / 10 / 20 trading days: return, Nifty over the same days, max gain, max drop, SL or target first; charges estimated
- Manual entries: stocks the owner picks by their own method (patterns, results, fundamentals) with entry, SL, target and reason, tracked the same way, so system vs owner can be compared
- Rows are permanent (exception to the 90-day board retention, ~2-3 MB a year) and cannot be edited or deleted
- New strategies and patterns join from the day they are added; never backfilled
- `/journal` page with filters and summary cards; reports: overall vs Nifty, by score band, by strategy, by market mood, bearish list, system vs manual
- Reviews: monthly mini report; quarterly review report (Indian FY quarters) with an "enough data?" badge (under ~50 signals = too early) and a change log with before / after; small changes per quarter, big ones only after 2+ quarters
- Phase 3 paper trades link to journal rows (what the system said vs what was bought)

### Data and storage budget (agreed 2026-11-24; free reserve cut to 100 MB on 2026-11-28): keep ≥ 100 MB of the database's 500 MB free
Measured 2026-11-24: DB 53 MB; candles 1D 5y 7.4 MB, 1h 2y 18.4 MB, 15m 6mo 15.1 MB (527 instruments); ~110 KB per stock with 15y daily.
| Area | Max | Rule |
|---|---|---|
| Preload candles (527, 1D 15y + 1h 2y + 15m 6mo) | 90 MB | always kept |
| Searched stocks outside the preload set | 80 MB (~730 stocks) | LRU by `last_viewed_at`, evicted only when full |
| Backtest runs | 30 MB | saved runs kept; unsaved expire after 30 days; per-user cap |
| Paper trading | 15 MB | kept (orders, fills, wallets; stocks with paper orders or trades are pinned) |
| Patterns / screener / Signal Board | 20 MB | latest + 90 days |
| Users, watchlists, drawings, audit | 15 MB | audit 90 days |
| Delivery data (NSE daily file, every NSE stock, 5 years) | 60 MB | kept; compact series per stock (`delivery_series`); measured 2026-11-29: 13 MB of data, ~32 MB on disk after the backfill's rewrites (reused by daily updates) |
| Postgres overhead | ~90 MB | margin |

Budgets rebalanced 2026-11-29 from measured use (preload 51, cache 0.3, runs 1, paper 0.2, patterns 2.1, app 1.6, delivery 32.5, overhead 23.2 MB); the hard limits are only the 400 MB view-only line and the cache cap.
- Pinned (never evicted): watchlist stocks, stocks with drawings, open paper positions, stocks in saved strategies / runs
- Eviction removes candles only; drawings, trades and runs are separate tables (drawings store time + price, so they reappear when the candles are fetched again)
- Above 400 MB used: new stocks are shown but not stored (view-only) until space is freed
- Nightly storage guard (GitHub Actions): measures sizes, cleans in order (expired runs → old history → LRU candles), alerts on the health page (Telegram from Phase 3); storage meter per area on the health page
- Every new feature ships with its retention rule and a test
- 1m candles are not stored (Angel gives 30 days per call; 5y would need ~2 GB); see backlog

### NSE changes: nothing market-specific is hard-coded (agreed 2026-11-24)
NSE, SEBI and the budget change rules often, so every such value lives in versioned reference data with an `effective_from` date, and a backtest uses the rule that applied on each trade date.
- Reference data (data files in git + small DB tables where users edit): charges and taxes (STT, stamp, exchange, SEBI, GST, DP, STCG / LTCG, exemption), broker profiles, session times (09:15 open, 15:15 square-off, 15:30 close, special / muhurat sessions), holiday calendar per year, index member lists with dated snapshots, Nifty 50 weights, MTF leverage and interest, F&O lot sizes and expiry rules (Phase 5), tick size and circuit bands where used
- Instruments are keyed by Angel token, not symbol; symbol renames, mergers, delistings and new listings come from the monthly instrument job and keep a history, so saved drawings, runs and trades stay linked
- Update paths: monthly job (scrip master, index lists), a reminder list for manual updates (holidays when NSE publishes the next year, weights after March / September rebalancing, budget changes to STT / tax), each update a small reviewed commit
- Checks: CI fails a month before the holiday list runs out; the health page shows each dataset's "as of" date and flags stale ones; tests pin old rates to old dates so a new rate never changes past results
- Saved runs record the reference-data versions they used (already in the cache key), so results stay reproducible after a change

### Code structure for Phase 2 onward (clean, production level)
- Backend analytics as packages, one job per module: `backend/analytics/indicators/` (split by family: moving averages, oscillators, bands, trend, volume, levels), `backend/analytics/strategy/` (schema, registry, signals, library), `backend/analytics/backtest/`, `backend/analytics/tax/`, `backend/analytics/scoring/` (Signal Board score); rate tables as versioned data files next to their code
- HTTP stays thin in `backend/api/routes/` (`strategies.py`, `backtests.py`, `board.py`); DB work and orchestration in `backend/services/` (`backtests.py`, `strategies.py`, `storage_guard.py`, `signal_board.py`); jobs in `scripts/` + `.github/workflows/`
- Frontend: routes in `app/backtest/`, `app/board/`; UI in `components/backtest/`, `components/board/`; pure logic + tests in `lib/backtest/`
- Tests mirror the code: `tests/analytics/`, `tests/api/`, `tests/services/` (existing flat tests moved in the same refactor)
- Every module small, typed (mypy strict / TS strict), with tests next to its feature; no dead code

## Phase 3: Stocks paper trading
Decisions (owner, 2026-11-25): wallet Rs 10,00,000 (reset option); intraday (MIS) leverage 5x (dated reference data); steps 1-4 built in one batch; chart trading styled like the owner's TradingView screenshot (labelled entry / target / SL lines with qty and Rs P&L, ✕ to cancel, drag to modify).
Design: fills always happen on the server (`backend/paper/`, pure and tested); live checks and after-market reconciliation use the same matching rules. Each wallet keeps `checked_until`; a check after a gap of more than 15s first replays Angel's 1-minute candles for the gap (up to 29 days), so fills do not depend on the app being open. Cash, margin and P&L are derived from the fills alone (FIFO lots), so P&L always reconciles to the trade list.
- [x] 1. (done 2026-11-25) Order engine: wallet, orders, fills (migration `0014`); market / limit / SL / SL-M; bracket (target + stop legs, one cancels the other; delivery legs stay until hit like a GTT, intraday legs go at square-off); intraday vs delivery (delivery is long only, sells need holdings); day orders expire at the close; orders outside market hours are after-market orders for the next open; checks: market hours, 15:15 intraday cut-off, trigger vs last price, target / stop side, funds (margin + charges, minus money set aside for pending orders); charges from the backtest charge tables (user's broker plan); fills: market at best ask / bid from market depth (else last price + 0.05%), limit at the price or better, stop gaps at the open, path rule when both legs are inside one candle
- [x] 2. (done 2026-11-25) API + live fills: `/api/paper/sync` (prices since the last check, then the full snapshot), preview, place, modify, cancel, exit position, reset, trade history; polled every 3s while the market is open and the tab is visible
- [x] 3. (done 2026-11-25) Broker-style order ticket (Buy / Sell switch, Intraday / Delivery, quantity with Rs 10k-1L quick amounts, order types, target and stop-loss in % or price with Rs P&L and risk : reward, margin / charges / available preview, after-market notice) from the stock page (sticky bar on phones), watchlist rows, pro chart; `/paper` page (account value, total / today's P&L, available; tabs positions, holdings, orders with bracket legs grouped, trades, funds with reset); fill notices
- [x] 4. (done 2026-11-25) After-market reconciliation: `paper-reconcile.yml` (15:50 IST + 18:00 IST fallback, Mon-Fri) replays the day's 1-minute candles for every wallet with that user's own session; users without a session today are reconciled on their next login. 15:15 intraday square-off (first candle from 15:15, else the last price at the close); delivery buys show as holdings from the next day
- [x] 5. (done 2026-11-27) Trading on the chart (owner's TradingView screenshot): entry, target and SL as labelled lines with qty and live Rs P&L; drag a line to modify, ✕ to cancel; filled positions show average price and running P&L; off-screen lines pin to the edge; "+" by the price axis places a limit / stop order at that price
- [x] 5b. (added by the owner 2026-11-27, before step 6; done 2026-11-27) Groww-style paper page and MTF:
  - [x] 5b-1 (done 2026-11-27) Segments Equity / MTF / F&O (F&O = later phase); wallet strip; tabs Holdings / Positions / Orders / Trades / Funds; holdings card (value, 1D returns, total returns, invested, eye hides amounts); holdings list with stock name, intraday sparkline vs previous close, sort, "<>" value column (current (invested) / returns % / 1D returns %), tap a row for Chart / Buy more / Sell
  - [x] 5b-2 (done 2026-11-27) Portfolio analysis page (`/paper/analysis`, as of the previous trading day; XIRR after 30 days, simple return before): current vs invested over time (1M / 6M / 1Y / All), XIRR vs NIFTY 50, market cap split (Nifty 100 = large, Midcap 100 = mid, rest small; approximate), sector allocation donut (Nifty 500 industry), asset allocation, tax loss harvesting; dividends stay in the Phase 6 backlog (no free source)
  - [x] 5b-3 (done 2026-11-27) MTF trading (Angel One rates owner-confirmed: 4x, 0.041% a day from the buy day to the day before the sell, pledge Rs 20 + GST per buy; forced exit when the margin shortfall is more than free cash; per-stock leverage 100 / NSE VaR+ELM margin, eligible = Nifty Total Market with margin under 50%, from the daily NSE VaR file): MTF product (4x, dated reference data), daily interest on the borrowed part, forced exit when margin runs short; MTF tab with its own positions
- [x] 6. (done 2026-11-27) Telegram + Signal Board v2: fill / stop alerts, morning top 10, storage guard alerts; one-click (confirmed) paper buy from Triggered signals with guard rails (max 10 open, max 3 per sector, no duplicates); paper trades linked to journal rows (`journal_entry_id` column ready)
- [x] 7. (done 2026-11-27) 1D strategy auto paper-trade (daily cron) with a kill switch; Telegram notifications
- [x] 8. (done 2026-11-27) Paper trading retention rule (cancelled / rejected orders 90 days, fills forever), P&L reconcile check (nightly, owner alert on mismatch), docs, commit
- **Done when:** manual and strategy trades fill correctly; P&L reconciles.

## Phase 4: Hardening + Candlestick patterns
- [x] (done 2026-11-27) Security review (`docs/SECURITY.md`), dependency audit in CI (pip-audit, npm audit; FastAPI 0.165, cryptography 50), weekly encrypted backups (`backup.yml`, `docs/BACKUPS.md`; needs two owner secrets), security headers, health page shows job freshness (board, pattern scan, MTF margins)
- [x] (done 2026-11-27) Pattern library: 69 candlestick patterns (1-5 candles) with rule, meaning and textbook shape (`backend/analytics/patterns/`), each shape self-tested against its rule; nightly scan inside the Signal Board batch (`pattern_hits`, migration `0017`, 90 days), on demand for any stock
- [x] (done 2026-11-27) Pattern Lab (`/backtest/patterns`, owner: separate from the strategy backtest, own look, chart-first): pattern library with structures and per-stock record, chart with every appearance marked, focus card (win rate ring, average / median return, edge over a normal day, profit factor, best / worst, MFE / MAE, return histogram), every appearance table, entry next open or on breakout, exit after N days or stop + R target, 1-15 years; today's screener across stocks; patterns on the pro chart (daily); watchlist pattern alerts on Telegram; patterns as strategy conditions (`{"pattern": id, "within": n}`) with 3 built-in pattern strategies
- [~] Signal Board v3: candle badges on board cards and the 3 pattern strategies feed the score through the normal strategy hits; "Forming" state and a separate pattern weight in the score left for the Phase 6 Board v3 review
- [ ] Owner's own strategies (need candlestick patterns, quarterly results and fundamentals): `pattern` conditions now exist; `fundamental` conditions need a free and legal fundamentals source (Angel has none; options: NSE / BSE result filings, owner CSV upload). Owner writes the strategies in plain words beforehand
- **Done when:** pattern alerts fire daily; security checklist passes.

### Candlestick update (agreed 2026-11-29; build order A + C, B, D, E, owner "done" after each)
Mockup (owner approved): row as today (glyph, symbol, pattern, side badge, "Confirmed" / "Confirmed · broke out", date below), confirmations meter in the corner, details only on click.
- A. Bugs: Pattern Lab keeps the old stock when opened again from another row (sync stock and pattern from the URL); home card "See all (N)" counts the filtered list and opens `/patterns` with the same filters.
- B. Pro chart: patterns menu Off · All · Bullish · Bearish · Neutral (default Off, remembered); click a mark: card with name, meaning, entry (next open), 8% stop, 20-candle swing target, result and 10-day move.
- C. Pattern Lab: separate Entry | SL | Target columns on the web, no wrapping; phone: stacked focus card and appearance cards; no subtitle under the heading; trade not taken when the target is under 5% away, every "Not taken" shows its reason ("target too close (0.22% away, min 5%)"); 10-day move coloured by the pattern's direction; Pattern column hidden when one pattern is focused; each appearance shows its confirmations (N/7, details on click) and a "Min confirmations" filter recomputes the win rate; the trade rule lives in one place.
- D. Home card + `/patterns`: one row per stock with its patterns of the last 3 sessions, "Mixed" badge for bullish + bearish; labels "Formed 27 Nov" / "Formed 26 Nov · broke out 27 Nov" (same in the Lab); sort: broke out, then more same-direction patterns, then more confirmations, mixed / neutral last; stock list dropdown next to All / Bullish / Bearish: Nifty 500, Large cap (Nifty 100), Mid cap (Midcap 150), Small cap (Smallcap 250), Watchlist (note for watchlist stocks outside the scan); click a pattern name: Lab with that pattern; click the row: Lab with all patterns; click the meter: confirmations only.
- [x] (done 2026-11-29) A + C, B, D, list redesign (option H), E (E1 list, E2 Pattern Lab).
- E. Confirmations (7), computed in the nightly scan and stored with each hit: volume (x 20-day average), delivery (% and x usual, from `delivery_series`), trend (200 DMA), support / resistance (price and distance), RSI(14), candle size (x ATR), market (Nifty 20 days); meter "N/7" with values on click; filters Volume ≥, Delivery ≥, Min confirmations, With trend, At support / resistance; volume and delivery only after the close; missing data = "no data", not a fail.
- All thresholds in one settings file (`backend/analytics/patterns/confirm_rules.py`; owner approved 2026-11-29): volume ≥ 1.5x its 20-day average, delivered qty ≥ 1.5x its 20-day average, close above (bearish: below) the 200-day average, pattern low within 3% of support (lowest low of the 60 days before; bearish: high near resistance), RSI(14) ≤ 40 (bearish ≥ 60), last candle range ≥ 1x ATR(14), Nifty 50 up (bearish: down) over 20 days. Raw values are stored, so new limits apply to old patterns too. Min target 5% stays in `rules.py`.
- Review after 1-2 months (with the Journal's quarterly review): which confirmations really lift the win rate in the Lab; drop or retune the rest.
- Done already: nightly crash fix, 100 MB free reserve, company names in search, delivery data for every NSE stock (5 years + daily job).
- Later: Telegram alerts in the new format (with the Telegram update after Signal Board / Journal).

## Phase 4.5: Candlestick trading system + Journal (agreed 2026-11-29) ✅ done 2026-12-01
Goal (owner): fair, realistic entry / SL / target so past results are not flattered; find the bullish patterns that really made money on each stock; show and alert them when they form; forward-test 4 ways of trading them for 6 months.

Trade rules (one settings file, same for every stock and pattern, fixed before testing):
- Entry A: next day's open. Entry B: price crosses the pattern's high within 2 days, else no trade; skip when the entry gaps more than 1 x ATR(14) above the high.
- SL: pattern low − 0.2 x ATR(14); skip when the risk is more than 3 x ATR.
- Exit 1 (target): 2R, or the last swing high of the 20 candles before when it is nearer; skip when the target is under 1.5R; time exit after 15 trading days.
- Exit 2 (trailing): at +1R the SL moves to entry, then highest high − 2 x ATR (only moves up); no target; max 30 trading days.
- A1 = A + 1, A2 = A + 2, B1 = B + 1 (Telegram alerts), B2 = B + 2. Stop first when SL and target fall in one candle. Charges and slippage taken off every result. Bullish patterns are traded; bearish ones stay information only (no overnight shorts in cash).
- Replaces the 8% stop / 5% minimum target rule in `rules.py`.

Top patterns per stock ("edge"):
- Weekly job over the 15-year daily data: for every stock x bullish pattern, B1 trades: count, win %, average win / loss, profit per trade after charges, profit factor, a random-entry baseline on the same stock with the same rule, and the last 5 years on their own.
- Qualifies when: ≥ 8 trades, profit per trade > 0, profit factor ≥ 1.5, beats the random baseline, last 5 years profitable. Top 5 per stock by score. Small table (~15k rows).
- No pattern passing on a stock is a valid result, shown with the reason.

Steps (owner "done" after each):
1. Rule engine v2 (A / B entries, both exits, charges) + Pattern Lab shows A1 / A2 / B1 / B2 side by side (profit per trade, win %, average win / loss, trades, "little data" warning).
2. Pattern edge job + table; "Top for this stock" in the Lab, the home card and `/patterns` (sorted by it).
3. Pattern Journal backend: every qualified pattern from the nightly scan becomes a signal traded 4 ways (₹1,00,000 each, system rows shared by both users); nightly fill after the candle sync: waiting / running / target / SL / trailing / time / not bought, day-by-day P&L from stored candles.
4. Journal page: 4 sub-tabs (Candlestick, Signal Board, My Picks, Notes). Candlestick tab as the mockup: approach dropdown (A1-B2 with meaning), summary (total = booked + running, profit over time, today, won ring, profit per trade, days held, average win vs loss, best / worst, charges, "what do these mean?"), Running / Waiting to buy / Closed cards (SL → target bar, facts, "why bought" with the 7 checks, day by day), Test progress at the bottom (timeline, one lane per approach, verdict, "how is the winner picked?"). Colour per approach, animated, phone layout, no visible scrollbars. Signal Board and My Picks keep their data in the same simple layout; old tables move under "More stats"; Notes = change log + monthly review.
5. Telegram (owner 2026-11-29: ★ Top patterns must alert; extra tiers wait for Phase 6): an alert for every qualified (★ Top) pattern (no daily limit) with its record, B1 buy-above / SL / target and checks; buttons Chart · Why? (expands the same message with the reasons and 7 checks) · Journal; the alert's status line and SL → target bar are edited after each nightly run (waiting → bought → running → target / SL / not bought); bought / exit updates are replies to the alert; evening journal summary (new, bought, exits, running P&L, test so far) with Open Journal · Test progress buttons. Needs: inline keyboards, `editMessageText` (store each alert's message id), replies, callback queries in the webhook.
6. Pro chart: pattern marks on every timeframe (15m to 1M); track record and alerts stay daily only ("No track record on this timeframe" elsewhere).
7. Weekly report (owner 2026-11-29): every Sunday 9 AM a Telegram message for the week just ended (B1): signals / bought / closed / not bought, booked + running, won and profit per trade, Mon-Fri P&L bars, closed trades, still running, the 4 approaches this week, since the start (day N of 180, who is ahead), best / worst; buttons Open Journal · This week. Journal → Candlestick gets a "This week" card with the same numbers for the chosen approach, with previous / next week.

Winner rule (fixed now): after 180 days and ≥ 40 closed trades in every approach, the highest profit per trade after charges wins; within 0.3% the higher profit factor wins. The winner stays, the other three are removed and Telegram moves to it.

After Phase 4.5 (owner 2026-12-01): Phase 5 next. Signal Board / Journal deeper review stays on the pending list.

## UI redesign (owner 2026-12-01)
- [x] Paper section in the ink look (logo, desktop + phone layouts), done 2026-12-01
- [ ] Whole web in the same look, **after Phase 5** (owner 2026-12-01). Step order: (1) shell + Home, (2) stock page + chart chrome, (3) Sectors / Movers / Patterns / Index, (4) Watchlist, (5) Signals + Journal, (6) Backtest pages, (7) System + Login; mockups first, 4-5 variants where unsure

## Phase 5.1: Nifty 50 F&O, price-action calls + paper trading (agreed 2026-12-02)
Phase 5 is split (owner 2026-12-02): 5.1 = everything below; 5.2 = complex patterns and later improvements.
Decisions (owner, 2026-12-02):
- Scope: **Nifty 50 only** for now; Bank Nifty / Fin Nifty / major stock F&O later (Phase 5.2). Code is multi-underlying from day one (underlyings come from config).
- Nifty index + Nifty futures **5-minute candles** (history + daily update); futures give the volume (the index has none). Stocks stay on 15m.
- **Price-action calls** on 5m candles: levels (previous day high / low, opening range 09:15-09:30, swing highs / lows, round 100s) and setups (breakout + retest, rejection wick at a level, fake breakout, trend pullback, opening range breakout). Every setup is backtested on Nifty 5m history (index points; no options history exists) and goes live only if it passes and the owner approves. Safety: no call in the first 5 minutes or after 14:30, max 3 calls a day, ATM strike.
- Calls as **options (CE and PE)**: entry, SL, target (index levels converted to premium via delta, then tracked on the real premium); Telegram call, target hit, SL hit; to the owner **and the friend**.
- Live calls with the app closed: **Cloudflare Workers cron** (free) calls a Vercel cron endpoint every minute 09:15-15:30 on trading days (secret in a header, never in the URL); the endpoint reads the latest 1m / 5m candles with the owner's session, checks setups and open calls, sends Telegram. Calls arrive ~5-30 s after the 5m candle closes.
- Session: **owner logs in daily** (no auto-login for now); Telegram reminder at 08:45 if not logged in.
- App open: Nifty page + option chain with tick-by-tick prices over Angel WebSocket V2 from the browser.
- Code fully separate from equity: `backend/fno/` (data, levels, setups, backtest, calls, options, paper), `web/app/fno/`, `tests/fno/`, DB tables prefixed `fno_`. Shared only: `backend/core` pieces (login, Angel client, Telegram, holidays, candle store). Existing equity code is not moved.
- **Separate F&O paper wallet Rs 5,00,000**; reset only when no position is open and the cash cannot buy even 1 lot (enforced on the server, for everyone including the owner).
- **Separate F&O paper engine** (`backend/fno/paper/`); the equity engine is not touched.
- Lot size, expiries and strikes always come from the daily scrip master (Nifty lot is 65 today), never hard-coded.
- **Buying and selling have separate logic.** Each 5m candle: (1) day type, trending or range (opening range width, direction, VIX); (2) level; (3) setup; (4) trending → buy CE / PE, range → hedged sell (credit spread, iron condor on range days); (5) strike, entry, SL, target, safety checks. Candlestick patterns only as confirmation at a level. Exits: buying target 1.5-2R, SL to entry after 1R, time stop 3 candles, SL on the index level; selling target 50-70% premium decay, SL premium 2x or level break; everything closed by 15:15. **Never naked selling.** Build order: buying first, then hedged selling.
- Price-action details (owner left them to Claude, 2026-12-02): call = level + candle + trend together, never a candle alone; candle types and "at a level" are numeric rules whose thresholds come from the backtest; entry on the breakout and after a retest both backtested, the better one goes live; counter-trend setups are not sent (shown in a "Skipped" list with the reason); target = 2R or the next level, whichever comes first; option SL / target from index levels via delta, the index level is the real trigger; event days (budget, RBI policy, election results; owner-edited list) → no calls; every setup is shown in plain English with its backtest before the owner approves it, then a few weeks paper-only with a Calls Journal; a setup that does badly live is switched off.
- Market context (no paid news): event calendar (RBI policy, budget, election results, US Fed / CPI, expiry day; yearly reference data) → no calls around / on those; India VIX "fear meter" (sudden VIX jump → calls paused 30 min, Telegram notice); big gap open (150+ points) → first 15-30 min watch only. FII / DII cash and NSE participant-wise F&O OI (free daily files) → next day's bias filter, kept only if the backtest shows it helps, otherwise info only.
- Greeks (computed live by us from the live premium, Nifty, time to expiry; IV from the bid / ask mid; Angel's option Greeks as a cross-check): strike by delta (buying ~0.5, selling ~0.2), IV level picks buying vs selling, theta rule (no buying calls after 13:00 on expiry day), highest call / put OI strikes added as live resistance / support levels, PCR, net delta of multi-leg positions.
- Liquidity (two meanings, both used): (1) tradability: only strikes with a tight bid-ask spread and enough OI / volume are used for calls; paper fills walk the market depth when the quantity is bigger than the best level; (2) price-action liquidity: stop-loss pools above equal / swing highs and below equal / swing lows; "liquidity sweep" setup (wick through the pool, close back inside) and fair value gaps as setups, backtested like the rest.
- Swing-based chart patterns in 5.1: double top / bottom, triangle / squeeze, flag, trendline break; each drawn on the chart and backtested.
- **Capital first** (owner 2026-12-02: "protect capital like big traders"): 1% of the F&O wallet at risk per call (lots = 1% / risk per lot, rounded down; 0 lots → no call); daily loss limit 2% and 3 SLs in a row → no more calls / paper trades that day; weekly limit 4% and monthly limit 8% → calls stop (monthly: review); risk halves to 0.5% while the wallet is 5%+ below its peak; 15-min cooldown after an SL; never averaging a losing position; total open risk max 2%.
- More context concepts (owner 2026-12-02, each affects calls only if the backtest shows it helps, else info only): VWAP from Nifty futures volume, CPR + pivot levels (narrow CPR hints a trending day), multi-timeframe trend (15m / 1h agree with the 5m setup), ATR-based minimum SL, market breadth (Nifty 50 advancers / decliners, heavyweights), and R-multiple / expectancy as the main scoreboard in the Calls Journal. FII data only from the previous day (no look-ahead; tested).
- Also in 5.1 (owner 2026-12-02): rules built on 2021-24 and tested on 2025-26, no tuning on the test years; every backtest result after charges and slippage; separate expiry-day rules and results; call validity 10 min (entry not reached → "Expired"), no opposite call while one is open, SL to entry at 1R (partial booking vs trailing decided by the backtest); Replay of any past day candle by candle with the calls the system would have made; Telegram `/pause` and `/resume`; a setup whose last 20 calls are net negative switches itself off (Telegram notice, owner can switch it back on); tracking failure (session lost, Angel down) → immediate Telegram with the open call's SL; the bot stays private (SEBI: no public calls).
- **Live watcher for 2-5 s calls** (owner 2026-12-02): a Cloudflare Durable Object holds the Angel WebSocket during market hours (owner's feed token in memory only, data-only), builds 1m / 5m candles from ticks and posts each closed candle and level crossings to a Vercel endpoint, where the one Python rule set decides and sends Telegram (call ~2-3 s after the candle closes; level-break entries and SL / target alerts on the tick). The 1-minute Cloudflare cron stays as a backup (calls 5-30 s late if the watcher is down; watcher down > 1 min → Telegram notice). Free-tier limits checked at setup; tick-based rules are backtested on 1m candles (close, not exact).
- **Strategy library** (owner 2026-12-02): ~40 known rule-based strategies (intraday buying and selling in 5.1; BTST / positional in 5.2), each with a report card (train 2021-24 vs test 2025-26, win rate, average R, max drawdown, after charges, best time, expiry day) and a leaderboard. Telegram only for strategies that pass both periods and the owner approves; the rest stay in an in-app "Watch" list. Several strategies agreeing → one call marked "N strategies agree".
- Trust rule: a strategy is "proven" only after at least 50 live paper calls or 6 weeks, with expectancy near its backtest.
- Each user's lots come from 1% of their own F&O wallet (same call, different lots).
- Telegram: calls and SL / target hits with sound; small updates (SL moved, status) silent.
- Backtest of both uses premiums estimated by Black-Scholes from Nifty + India VIX history, labelled "estimated".
- Data accuracy: all prices from Angel (no invented data); calls carry a max entry price; paper fills at the real ask / bid at fill time, SL / target filled at the level (or the gap price) from 1m high / low even if the alert is late; stale or missing data (> 1 min) → no call, Telegram notice; every price shows its time, red warning on screen when older than 5 s; F&O charges from dated tables (owner confirms Angel's rates).

Steps (owner "done" after each, deploy after each):
Build order (owner 2026-12-02): a thin but complete loop first (data → a few strategies → live call → paper trade), then the rest step by step.
- [x] 1. (done 2026-12-02) Nifty data: 5m + 1m candles (index + futures, history + daily), India VIX, Nifty F&O contracts (lots, expiries, strikes) from the scrip master, daily refresh; **start recording our own options data** (ATM ±10 strikes CE + PE, 5m candles + OI, ~10-15 MB a year) so real premiums can later check the estimated backtest; data health page
  - How it works: `fno-data.yml` (16:10 IST, Mon-Fri) sends the Nifty index contracts from the scrip master, then records in 45 s batches with the owner's session: Nifty index 5m + 1m and India VIX 5m + daily since 2021, near + next month futures 5m (+ OI) and 1m (last 100 days on first run), options ATM ±10 of the nearest expiry (both expiries on expiry day) 5m + OI from today; a strike once recorded keeps being recorded until expiry. Angel serves no data for expired contracts, so futures / options history exists only from what we record. Tables `fno_contracts`, `fno_series` (same candle codec + OI); storage area `fno_data` 25 MB (~20 MB after the first year; review then). Page `/fno/data` (link on System).
- [x] 2. (done 2026-12-02) Live Nifty page + option chain (WebSocket ticks, OI, IV, Greeks, PCR); mockups first
  - Design approved (owner 2026-12-02; the mockup was removed 2026-12-11, the real /fno page replaced it): F&O has its own look (navy-black, amber accent, calls orange, puts teal, mono numbers) and its own top bar (Equity | F&O switch; Live · Calls · Paper · Journal · Data). Desktop: strip (Nifty, futures + basis, VIX, PCR, max pain, ATM straddle, support / resistance from max put / call OI); big 5m chart with chart tabs (NIFTY 50 + any opened CE / PE, max 6), thin OI bars at each strike next to the price axis (OI toggle), full-chart toggle, crosshair with O / H / L / C; slim chain (360 px: call LTP | strike | put LTP, OI / change in OI / IV / change % as a bar behind the LTP, expiry dropdown, spot line between the two strikes around the price); clicking a CE / PE opens its premium chart in the same place with an OI / IV / delta / theta line and a Buy / Sell bar. Phone: Groww-style chain (strike fixed in the middle with expiry dropdown and OI bars, call columns scroll left and put columns right in sync: price, OI, IV, delta, theta, gamma, vega; value + % change; spot pill line snapped between the two strikes around the price; columns on / off; Nifty chart sheet); tapping an option opens its own page (back, CE / PE switch, chart, Greeks, depth, Buy / Sell). Buy / Sell, B / S marks and entry / SL / target lines on the option chart work only from step 6 (paper engine).
  - Live prices: the page polls our API every second (Angel FULL quotes for the chain, index, futures, VIX in one call); every price shows its time and a red "prices N s old" warning after 5 s. Angel's browser WebSocket needs the feed token in the URL (against the no-secrets-in-URL rule), so true ticks come after step 5 through the Cloudflare watcher.
  - How it works: `GET /api/fno/live` reads Nifty + India VIX (NSE) and the near future + ATM ±10 strikes CE / PE of the chosen expiry (NFO) in one Angel FULL quote call with the user's own session; IV from the bid / ask middle (Black-Scholes, `backend/fno/pricing/bs.py`, risk-free 6.5% in `backend/fno/config.py`), Greeks from that IV; PCR, max pain, support / resistance and straddle over those 21 strikes. `GET /api/fno/chart` = last 3 sessions of 5m candles (+ OI, IV, delta, theta per candle for options), own session. `GET /api/fno/oi-prev` = previous-session OI from the owner's recordings, owner only (the friend sees OI without the change). The page polls every second while the market is open and the tab is visible (every minute otherwise); the live price is folded into the last 5m candle. Chart = `components/fno/chart/fno-chart.tsx` (one replaceable component).
  - Later (owner 2026-12-02): the chart UI and structure (desktop chart and the phone option page) will be redesigned; build the step 2 version so the chart is one replaceable component.
- [x] 2d. (owner 2026-12-10; desktop done 2026-12-10, phone done 2026-12-11) F&O UI redesign, built on localhost and checked by the owner before any push. Desktop: the equity pro chart (TradingView-like: drawing tools, indicators, timeframes) for Nifty with a full-screen button; option chain at the side; a scrolling strip at the top (other indices, India VIX, every strike the user opened, e.g. 25600 CE, with live prices, like the home page ticker); the area under the chart stays empty for later. Phone: Groww-like throughout. Both: every F&O paper buy / sell shows on the Nifty chart as a B / S mark at that candle, and the whole day's P&L shows (desktop: at the side, phone: at the bottom). Five static mockups (A-E) were rejected; the owner described this layout instead.
- [x] 2e. (owner 2026-12-10: moved up from step 6; done 2026-12-11, live-market check Mon 14 Dec) F&O paper engine first, so buy / sell, the chart marks and the day's P&L work; then steps 3-5.
  - How it works: `backend/fno/paper/` (pure: `types`, `matching`, `engine`, `ledger`, `charges`; with DB / Angel: `prices`, `service`, `orders`, `view`), routes `/api/fno/paper/*`, tables `fno_paper_accounts / _orders / _fills` (migration 0026). Wallet Rs 5 lakh; Intraday (MIS, squared off 15:15) or Overnight (NRML, to expiry); market / limit; stop loss, target and trailing stop (points, moves with the best price, checked before it moves); long options hold their premium, short options block ~10% of the strike value (approximate). Live fills walk the five-level market depth; 1-minute candles fill at the level with slippage (0.25%, at least a tick). Expiry: positions settle at intrinsic value from Nifty's close (STT on an exercised long). Charges: Rs 20 brokerage, STT 0.1% on sells, NSE 0.03503%, SEBI, stamp 0.003% on buys, GST (dated table `backend/reference/fno.py`). Reset only when nothing is open and the cash cannot buy one ATM lot.
  - Vercel CPU: the page does not poll every few seconds. It asks the server when it opens, after an order, when a live tick reaches a pending level, and once a minute while something is pending or open; each run replays the finished 1-minute candles since the last replay (at most every 75 s), so a level touched between runs still fills. The after-close job (`paper-reconcile.yml`, on GitHub) replays the rest of the day for every wallet.
  - UI: desktop order box places orders (Intraday / Overnight), Positions / Orders panel beside the chain (Exit, Cancel), day P&L card and chart tag live; phone order page places, Positions tab (cards with stop -> target bar, Exit), Orders tab (pending + today's timeline), P&L bar on every screen. B / S marks on the Nifty chart (with the option) and on each option's chart (with the price), plus entry / stop / target lines.
- [x] 3. (done 2026-12-11) Levels + context (PDH / PDL, opening range, CPR + pivots, VWAP, swings, round numbers, OI levels, day type) on the chart + pricing math (Black-Scholes, IV solver, Greeks, payoff; pure, tested)
  - How it works: `backend/fno/levels/levels.py` computes every level of a session from closed 5m candles (prices in paise in, Decimal rupees out): previous day H / L / C, opening range 09:15-09:30 (after the 09:25 candle closes), CPR (P, TC, BC) + R1 / R2 / S1 / S2, VWAP (the index weighted by the near future's volume candle by candle, so no futures premium), the last 3 confirmed swing highs / lows (2 candles each side), and 100s within 300 points. OI support / resistance come from the live chain. `daytype.py`: Forming until 09:30; Trend up / down when the last 2 closes are outside the opening range and at least one sign agrees (opening range <= half the previous day's range, narrow CPR < 0.25%, India VIX up 5%+); otherwise Range, always with the reasons. These thresholds are first guesses; the step 4 backtest sets them. `backend/fno/pricing/payoff.py`: multi-leg P&L at expiry (exact) and today (Black-Scholes at each leg's IV), breakevens, max profit / loss (None = unlimited), net Greeks; Black-Scholes, the IV solver and Greeks were already in `bs.py` (step 2).
  - API: `GET /api/fno/levels` (own session) shares the chart's 60 s candle cache, so the chart and the levels cost one Angel index call; the near future's 5m volume is one more call (also cached); India VIX change % comes from the page (it already has it from `/api/fno/live`).
  - UI: Nifty chart on desktop and phone (`components/fno/desk/nifty-chart.tsx`): level lines with names on the price axis, "Levels" menu with 7 groups (previous day, opening range, CPR + pivots, VWAP, OI on by default; swings, round numbers off), remembered per browser; day type chip, tap for the reasons and CPR width. Refreshed just after each 5m candle closes while the market is live.
- [ ] 4. Backtest engine (train / test years, charges + slippage, estimated premiums, R-multiples) + first 5 strategies + report cards + Replay of any past day
- [ ] 5. Live calls: Cloudflare watcher + 1-minute backup cron + Telegram calls / SL / target, call validity, `/pause` `/resume`, failure notices; **shadow mode** first (2 weeks, owner only, "TEST" label), then the friend
- [ ] 6. (the engine itself was built in 2e) One-tap paper trade from a call + capital rules (1% risk sizing, daily / weekly / monthly loss limits, cooldown) + Calls Journal
- [ ] 7. More strategies (~40 intraday) + leaderboard + "Watch" list + hedged selling + multi-leg builder + payoff + expiry settlement (cash at intrinsic)
- [ ] 8. Context filters from the backtest (FII, breadth, multi-timeframe, VWAP), auto-disable, tests, docs, commit
- **Done when:** Nifty calls arrive live with entry / SL / target, and single and multi-leg Nifty F&O paper trades work end to end, including expiry.

## Phase 5.2: F&O improvements (after 5.1 has run live for a while)
- **First: BTST + positional calls** (owner 2026-12-02): BTST call 15:05-15:15 (strong close, PDH close, VWAP / breadth agree, no event next day), next-day morning plan (gap up book, flat-open time exit, gap down exit); positional 2-10 days from daily / 1h setups, evening call, entry next morning, closing-basis SL, daily status message; next-week expiry, ITM options or debit spreads; lots sized for a 1.5% adverse gap at 1% risk; own risk bucket, total open risk with intraday max 2%; backtest on 15+ years of daily data
- Volume profile / POC levels, Bank Nifty confirmation, order flow (bid / ask pressure)
- Complex chart patterns: head & shoulders (and inverse), wedges, cup & handle; order blocks; only after the simple setups have live proof
- More underlyings: Bank Nifty, Fin Nifty, then major stock F&O (config only)
- News headlines (free RSS) shown in the app, for reading only, not as a signal
- Owner auto-login for the live calls (needs MPIN + TOTP secret in secrets and 2FA on GitHub + Vercel first)
- Improvements found from the Calls Journal after live use

## Phase X: TradeLab SaaS (new production system; owner 2026-12-02)
- **When:** only after this system has run live and been tested for **at least 7 months** (earliest July 2027), and once a market data vendor is chosen. Not before.
- **What:** a new, clean, production-standard replica of TradeLab built for scale (target ~100,000 users), not a retrofit of this app. This app stays as the owner's private lab.
- **Reused as-is:** the pure, tested logic (indicators, backtest engine, patterns, strategy rules, paper matching, charges / tax tables, F&O levels / setups / Greeks). Rule until then: new logic, F&O included, stays pure (no DB or Angel inside it) so it can be copied.
- **Rebuilt:** data layer on one licensed vendor feed (fanned out to users), own tick server, job workers + queue, scalable DB (separate store for candles), own signup / plans / billing, rate limits per plan.
- **Check first:** vendor + exchange data licence for redistribution; SEBI Research Analyst registration before giving calls to paying users; paid hosting (Vercel Hobby is non-commercial).
- Decided 2026-12-02: no MarketDataProvider seam in this app (the SaaS designs its own data layer); Phase 5.1 starts directly at step 1.

## Phase 6: Backlog (user's future ideas; don't build early)
- Candlestick alerts + returns, advanced version (owner 2026-11-29, parked from Phase 4.5): (1) alert tiers: besides ★ Top patterns, also alert patterns with 8+ trades or 10+ appearances on that stock; options discussed: "Watch" tier only when profit per trade > 0 with the failed check named in the message (suggested), or every such pattern with its record, or Top only; (2) a more advanced return system on top of the Phase 4.5 rules (A1 / A2 / B1 / B2, charges, edge job), to be discussed then.
- Pattern scan, same pattern two days running (owner 2026-11-29): today the nightly scan keeps one row per stock / pattern / day and "confirmed" (completed today) wins over "triggered" (yesterday's hit broken today), so the triggered event is dropped. Improve: keep both events (e.g. key with state, or a separate triggered row), show both on the home card / `/patterns`, and decide how a repeat counts in alerts and the score.
- Delivery data in the UI (owner 2026-11-29; data is stored since then for every NSE stock, 5 years): pro chart part [x] done 2026-11-30 at the owner's request; design: a yellow "D" toggle right after the timeframes in the pro chart header, ▾ menu to switch off any of the three views, which show together: delivered part of each volume bar solid (rest faded), ◆ spike marks over 2x the 20-day average plus accumulation zones, and a heat strip under the candles; legend line "📦 Delivered · % · x avg"; Buy / Sell move from the header to a bar under the chart (LTP + change, big buttons on phones). Earlier ideas: pro chart delivery pane (delivered part of each volume bar shaded, delivery % line, 20-day average); delivery spike marks (delivered qty over 2x its 20-day average); accumulation / distribution read (price flat or up with rising delivery % over 5-10 days, or falling with high delivery); "high delivery today" list; `delivery` conditions in strategies so the backtest and Pattern Lab can prove whether it improves results before anyone trusts it as a prediction.
- Delivery-based swing strategies (owner 2026-11-30, discussed in chat): delivery is a filter, not a signal alone; always compare each rule with and without the delivery filter (after charges, expectancy + drawdown), fix rules on 2021-24 and test on 2025-26 (no tuning on the test years); entry next day (the file comes in the evening). Ideas: (1) accumulation breakout: close > 200 DMA, close > 20-day high, volume >= 1.5x 20-day avg, delivered qty >= 1.5x its 20-day avg and delivery % above the stock's own 60-day median; buy above the breakout high, SL breakout low or 1.5 ATR, target 2R or close below 20 EMA; (2) quiet pullback: 50 DMA > 200 DMA, pullback to 20/50 EMA on falling volume and low delivery %, then a green candle with delivery above its average; SL below the pullback low; (3) silent accumulation: 10-15 day tight range while the delivered-qty average rises, buy the range breakout; exit rule for all: a big red day with high delivery (distribution). Watch for block / bulk deals (one-day spikes: use a 2-3 day read), lower normal delivery % in F&O stocks (separate thresholds). Needs `delivery` conditions in the JSON strategy rules first.
- Bulk / block deals from NSE's daily files (big buyers / sellers by name) as a pattern confirmation and a chart mark.
- Signal Board v3 deep review (owner 2026-11-25: "koi na koi error zaroor hoga"): re-check every strategy's entry / exit meaning on the board (which exits are really bearish, which entries are continuous states), score formula and calibration over many days (not one week), per-family caps, short-side logic, stocks with thin history, sector / market-mood context, and test against Signal Journal results before changing; also candlestick patterns + screener in the score (planned v3).
- Dividends in backtests (2026-11-24): add dividend income to strategies and buy & hold and compare with the Nifty 50 TRI; needs a free, legal corporate-actions source (dates + amounts). Until then all three are price-only (like for like).
- Past index member lists (2026-11-24): dated lists are recorded monthly from 2026-11 onward; older lists (to remove survivorship bias before that) only if a free source of historical constituents is found.
- Intraday auto-strategies with the app closed (needs a paid/always-on server)
- TradingView Advanced Charts library (free, needs an application to TradingView): full TradingView UI on our own Angel data via a datafeed. Only if approved; until then our Lightweight Charts pro chart + link-out.
- Sector index weights for their heatmaps (currently equal weight), if a reliable source is found.
- [x] (done 2026-12-09) Tick-by-tick live prices: Cloudflare Worker `trade-lab-live` hands Angel's WebSocket to the browser (ticket auth, tokens in headers); see PROGRESS "Live line".
- [x] (done 2026-11-28) Per-user Angel API keys ("2 lock-key"), needed before the friend joins (decided 2026-11-23: owner-only until then):
  - Each user creates their own SmartAPI app/key; asked once on first login (POST body), stored AES-256-GCM encrypted per user; "Change API key" option.
  - Daily login stays client code + MPIN + TOTP. Owner's key moves from Vercel env to the DB; cron uses the owner's stored key.
  - Never share Angel credentials between users.
- Chart terminal follow-ups: per-cell indicator layouts in multi-chart mode (now one shared layout), watchlist/object tree panels on phones, chart layout synced across devices.
- More chart indicators (Ichimoku, pivots, ZigZag, Connors RSI, etc.) and syncing the chart indicator layout across devices (now saved per browser).
- On-demand 1m candles only for ambiguous trades of the last ~30 days (fetched live, never stored).
- Custom strategy builder (moved here by the owner on 2026-11-24): build rules from indicators / prices / numbers with ALL / ANY, long or intraday short, "customize a copy" of a built-in, saved per user in the DB. A working browser-only version existed in commit 8a9e537 (`components/backtest/builder.tsx`, `lib/backtest/custom-store.ts`); the backend already accepts custom strategy JSON in `POST /api/backtests` and lists indicators at `/api/strategies/indicators`.
- Optional auto mode for Signal Board paper positions (off by default, kill switch); not approved, board is manual for now.
- Signal Board / scanner on all NSE + BSE stocks (now Nifty 500): extra Angel calls and Actions minutes. Storage (2026-11-29): 15y daily candles for ~2,200 NSE stocks ~240 MB, NSE + BSE ~550 MB, more than free Neon; plan: keep the last 2-3 years in Neon and older history as compressed per-stock files in free object storage (Google Drive only as a fallback: no queries, slow, token and rate-limit issues). Code already takes the stock universe from DB lists, keys data by exchange + token and runs batched, resumable jobs.
- Watchlist upgrades (owner request 2026-11-24): a lot of work planned on watchlists; owner will list the details.
- Paper fill slippage (owner 2026-11-27): optional small slippage (e.g. 0.05%) on paper fills so results are more realistic; off by default, shown in the trade details.
- Telegram bot stays silent to strangers (owner 2026-11-28): reply only to linked chats and valid `/start CODE` messages; unknown chats get no answer.
- Move existing equity code into its own `backend/equity/` folder (idea 2026-12-02); not during Phase 5, maybe with the UI redesign.
- Faster paper fills (2026-12-09): fills are decided by the server on each sync (3 s while the market is open and the tab is in use), so a limit / SL order can show "filled" up to ~3 s after the price touched it; prices and P&L already move live. Real-time fills need something on the server holding a live line (e.g. the Durable Object watcher in `workers/watcher/`).
- Share one live line between tabs of the same browser (BroadcastChannel + Web Locks), only if Angel's 3 lines per client code ever get tight.
- Some Playwright specs depend on the wall clock (e.g. `paper.spec.ts` during market hours) and several are flaky under parallel load: pin the clock in those specs and look at the slow ones.
- _(add ideas here)_

## Known limits
- Zero-bug guarantees are impossible; the tests and CI gate keep bugs low.
- Live prices stream only while the app is open. Intraday auto-trading with the app closed isn't possible on free tiers.
- Each user logs in via Angel once a day (sessions expire daily).
- F&O margin is approximate (not exact SPAN).
