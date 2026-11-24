# Progress

| Phase | Status |
|---|---|
| Planning | ✅ Done (2026-11-23) |
| 0 Demo (single stock, deployed) | ✅ Done (2026-11-23) |
| 1 Foundation + Data | ✅ Done (2026-11-23) |
| Chart terminal (TradingView-like) | ✅ Done (2026-11-24) |
| 2 Backtesting | ⏳ In progress (steps 1-3b, 4a-4c done) |
| 3 Paper trading | — |
| 4 Hardening + Patterns | — |
| 5 F&O | — |

## Live
- App: https://trade-lab-nse.vercel.app (API docs: /api/docs, health: /api/health)
- Repo: https://github.com/ColdCoder2002/trade-lab (private)
- Vercel project `trade-lab-nse` (team `alpha-centauri3`), functions pinned to `sin1` (Singapore, next to Neon)
- Neon `neon-bisque-harbor` (ap-southeast-1), Alembic head `0011`
- Cron: `signal-board.yml` after "Daily candles" (fallback 19:15 IST Mon-Fri); `proven-stats.yml` Sunday 06:00 IST; `update-checklist.yml` 1st of every month 09:00 IST (opens a GitHub issue); `storage-guard.yml` daily 18:30 IST; `daily-candles.yml` Mon-Fri 16:30 IST (batch sync until done, resumable; manual run with "force"); `instruments.yml` monthly (scrip master + index lists)
- CI: `ci.yml` on every push/PR: python, web, e2e (Playwright) → deploy to Vercel production only if all pass

## Phase 0 delivered
- Login: client code + MPIN + TOTP → Angel `loginByPassword`; allowlist checked before calling Angel; failed attempts rate-limited (5/client, 20/IP per 15 min, DB-backed); MPIN/TOTP never stored or logged; Angel tokens AES-256-GCM encrypted; session cookie httpOnly/Secure/SameSite=Lax, hashed in DB.
- Angel client: own thin httpx client with an endpoint allowlist (login, profile, candles, quote); tests prove order/GTT/eDIS endpoints are unreachable.
- RELIANCE 5y daily candles: Angel → Neon (`candles`, Numeric) with incremental sync; candlestick chart (Lightweight Charts v5).
- Live price: `/api/quote` polled every 3s during market hours while the tab is visible; today's candle updates live.
- Backtest: EMA 20/50 crossover, long only, next-day-open fills, ₹1,00,000, no charges yet; result card + EMA lines + buy/sell markers.
- Cron: `/api/cron/update-candles` protected by `CRON_SECRET` header; uses only the owner's (first allowlisted code) session of the day, otherwise skips.
- Quality: ruff + mypy strict + pytest (81), tsc + eslint + vitest (7) + build; CI green.

## Phase 1 delivered (2026-11-23)
- CI-gated deploys (Vercel git deploys off; `deploy` job needs python + web + e2e). Lint fails on warnings. ESLint stays on 9.x until Next's plugins support 10.
- Angel `AB1021` / 429 / 403 "access rate" retried with backoff; never counted as a failed login or an expired session.
- Audit log (`audit_events`): login ok/failed/blocked/not allowed, logout; IP hashed; 90-day retention; `/api/auth/activity` (own events only).
- Instruments: 2806 NSE stocks + 20 indices from Angel's scrip master; index member lists (Nifty 50/Next 50/Midcap 100/500 + 14 sector indices) from niftyindices CSVs committed in `data/indices/`.
- NSE 2026 holiday calendar (backend + `lib/nse-holidays.json`, test keeps them equal).
- Candles: compact zlib series per (token, interval) in `candle_series`, integer paise. Stored 1D 5y, 1h 2y, 15m 6mo; 2h/4h/1W/1M derived; 1D chart range uses live 5m. Preload set ~528 (index members + indices); other stocks fill on first view. Checked on real data: 15m→1h aggregation matches Angel's 1h exactly.
- Batched quotes (50 per Angel call), market overview (indices, Nifty 50 movers, heatmap), search, instrument detail, index members, recent views (ticker tape).
- UI: markets home, sectors page, stock + index pages (Groww-style simple chart with 1D-5Y ranges; [⛶] full-screen pro chart with 15m/1h/2h/4h/1D/1W/1M, candles/line/area, Volume, EMA 20/50, SMA 200, Bollinger, VWAP, RSI pane, OHLC legend), Ctrl+K or "/" search, ticker tape, constituents table with industry filter.
- Watchlists (`/watchlist`, star button), chart drawings (H-line, trend line, saved per user/symbol), "TradingView ↗" link in the pro chart (embed widget does not allow NSE symbols), weighted Nifty 50 treemap heatmap (light → dark shades by size of move) (also on index pages up to 100 members), dark/light theme (pre-paint, remembered), mobile bottom tabs.
- Pro chart polished to a TradingView-style layout; each candle size shows its full history.
- Tests: pytest 137, vitest 35, Playwright 36 (desktop + mobile).
- Not in Phase 1 (by design): friend login needs per-user Angel API keys (Phase 6 backlog item, needed before the friend joins).

## Chart terminal delivered (2026-11-24)
- Indicators: "ƒx Indicators" dialog (search with initials, "/" key), 33 indicators, each with Inputs / Style / Visibility settings, defaults, legend with values and hide / settings / remove / move pane. Python indicators (EMA, SMA, RSI, MACD, Supertrend, Bollinger, ATR, VWAP) for backtests match the chart (same hand-checked tests).
- Drawing engine on Lightweight Charts (one series primitive): place, select, drag handles, move, magnet (weak/strong), eraser, lock/hide/remove all, stay in drawing mode, undo/redo (Ctrl+Z/Y), Alt shortcuts, Delete/Esc, floating toolbar, settings (Style / Text / Coordinates / Visibility, levels editor, background, labels, reverse, quantity, arrows).
- 85 tools: Lines (9), Channels (4), Pitchforks (4), Fibonacci (11), Gann (4), Patterns + Elliott (11), Cycles (3), Projection incl. Long/Short Position (6), Anchored VWAP + Fixed Range Volume Profile, Measurer (3) + ruler, zoom in/out, Brush/Highlighter, Arrows (4), Shapes (10), Text & notes (10), emoji (40). TradingView-only content tools (Tweet, Idea, Image) skipped.
- TradingView-style colour picker (palette, custom, opacity, thickness, line style), shared by drawings and indicators.
- Right panel (desktop): Watchlist (live, search loads a symbol into the active chart), Object tree, Layout (1, 2 side by side, 2 stacked, 3, 4 charts). Orders / Holdings / Chain / Depth come with Phases 3 and 5.
- Drawings: generic schema (kind + points + style), Pydantic-validated allowlist of kinds and point counts (kept equal to the frontend by a test), 300 per chart, old saves upgraded on read.
- Tests: pytest 153, vitest 191, Playwright 37.

## Phase 2 so far
- Step 1 (2026-11-24): Python indicators matching the chart; pro chart indicators dialog (see Chart terminal).
- Step 2 (2026-11-24): strategy rules as JSON.
  - Format (`backend/analytics/strategy.py`, `schema_version` 1): `entry` and `exit` rules; a rule is a comparison (`gt`, `gte`, `lt`, `lte`, `crosses_above`, `crosses_below`) of two operands or an `all` / `any` / `not` group (max 30 conditions, 4 levels, 10 per group). Operands: `price` (open/high/low/close/volume/hl2/hlc3/ohlc4, `time` = IST HHMM), `value`, `ind` (name + params + output + source); each with `shift` (bars ago) and `factor` (e.g. 1.5 x volume average). Optional `stop_loss` / `target` (% or ATR multiple) for the engine in step 3. Short side and time / VWAP / opening range need intraday timeframes (1h, 15m). Unknown fields, indicators or params are rejected; no code is ever run.
  - Indicator allowlist (`backend/analytics/registry.py`): 34 indicators with param limits: SMA, EMA, WMA, Hull, DEMA, TEMA, VWMA, Bollinger (+ width), Keltner, Donchian, Highest, Lowest, StDev, Supertrend, PSAR, ADX/DMI, Aroon, Ichimoku (cloud top/bottom), MACD, RSI, Stochastic, Stoch RSI, CCI, Williams %R, ROC, Momentum, Awesome, ATR, MFI, OBV (+ signal), CMF, VWAP, Opening Range, classic Pivots. All hand-checked in tests.
  - Evaluator (`backend/analytics/signals.py`): one entry / exit flag per bar at the close; three-valued logic so warm-up bars never fire (also under `not`); indicator results cached per run.
  - 60 built-in strategies (`backend/analytics/library.py`): MA/EMA crosses incl. golden cross, price vs SMA 200 / EMA 50, EMA pullback, triple EMA, Hull turn, VWMA, MACD (signal, zero, EMA 200 filter, + RSI), Supertrend (+ EMA 200), PSAR, ADX/DMI, Aroon, Ichimoku TK + cloud breakout, RSI 30/70, Connors RSI 2, RSI 50, RSI 40 pullback, Stochastic, Stoch RSI, CCI (reversal, breakout), Williams %R, ROC, Awesome, Bollinger (bounce, breakout, + RSI, squeeze), Keltner (breakout, reversion), Turtle 20/10 and 55/20, 52-week high, volume breakout, MFI, OBV, CMF, intraday ORB 15/30 (long + short), VWAP (long, short, + EMA), pivot R1 breakout / S1 bounce, Supertrend and EMA 9/21 intraday shorts.
  - API: `GET /api/strategies/defaults` (all built-ins as JSON), `GET /api/strategies/signals?id=&symbol=&timeframe=` (signals on stored candles; no Angel calls).
  - Tests: pytest 202.
- Step 3 (2026-11-24): backtest engine, `/backtest` page, 15y daily data, storage guard.
  - Code layout: `backend/analytics/indicators/` (core, moving_averages, oscillators, bands, trend, volume, levels), `backend/analytics/strategy/` (schema, registry, risk, signals, library), `backend/analytics/backtest/` (settings, types, charges, sizing, trailing, fills, run, metrics, corporate), `backend/reference/` (versioned rates: charges, brokers, session, corporate actions), `backend/services/backtests.py`, `backend/services/storage.py`; tests mirror the code (`tests/analytics`, `tests/api`, `tests/services`, `tests/core`, `tests/db`, `tests/integrations`, `tests/reference`). Old EMA-only backtest and `/api/backtest/ema-crossover` removed.
  - Engine: pending order fills at the next open (gap aware); stop / target checked inside the candle, also on the entry candle; OHLC path rule or SL-first for stop + target in one candle (ambiguous trades counted with a best / worst range); precise mode reads stored finer candles (1W <- 1D, 1D <- 1h / 15m, 1h <- 15m); slippage on market / SL-M / gap fills only; exit reasons SIGNAL, SL, TARGET, TRAILING_SL, TIME, SQUAREOFF, END_OF_DATA; MIS square-off at 15:15 (or the session's last candle), late signals never carry overnight; shorts intraday only; cooldown after a stop; max holding bars; trading window inside a longer warm-up series.
  - Trailing: %, points, ATR, close below EMA / SMA (next open), Supertrend / PSAR line as the stop, step, plus breakeven (optionally + charges); activation %, high or close basis; old stop checked first, stops never loosen. Strategies carry defaults (breakouts ATR 3 x 14, intraday 1% after +1%).
  - Sizing: 100% capital, fixed qty, fixed Rs, % capital, risk-based; capped by cash incl. charges; compounding option.
  - Charges: Angel One / discount Rs 20 / zero delivery / full-service 0.3% / custom profiles; STT, stamp, exchange, SEBI, GST, DP from dated rate tables (old trades use old rates); STT and stamp rounded to the rupee.
  - Report: net and gross return, CAGR, max drawdown, win rate, profit factor, expectancy, avg win / loss, Sharpe, Sortino, Calmar, exposure, losing streak, charges breakdown, stock buy & hold, Nifty 50, train / test 70/30, split / bonus warnings.
  - API: `POST /api/backtests` (built-in id or custom strategy JSON; left-out risk fields use the strategy default, null switches off), `GET /api/backtests/options`; `GET /api/system/status` (storage meter, reference data dates); cron `POST /api/cron/storage-guard` + workflow `storage-guard.yml` (18:30 IST).
  - UI: `/backtest` (strategy picker with search + categories, stock search, timeframe, period 1Y-15Y / max / custom, capital, sizing, broker, SL / target / 6 trailing types / breakeven, accuracy, slippage, same-candle rule, cooldown, max holding, train / test; report with summary cards, notes, equity + drawdown, trades on chart, trade list, charges); stock page quick card links to it; `/system` page (avatar link) with the storage meter.
  - Data: daily history 5y -> 15y (backfilled once per stock on the next nightly sync; newly listed stocks are not refetched); storage guard: `candle_usage` (last opened), cache cap 60 MB with LRU eviction, pinned stocks (preload, watchlists, drawings), view-only above 300 MB used. Migration `0008`.
  - Checked on real data (RELIANCE 1D, 5y): buy & hold +15.98%; Angel's daily history is already adjusted for the Oct 2024 1:1 bonus (no split flagged).
  - Tests: pytest 273, vitest 200, Playwright 50 (desktop + mobile). CI fails a month before the holiday list runs out.
- Step 3 follow-ups (2026-11-24, owner feedback): stock page quick card replaced by a "Backtest it" button; `/backtest` redesigned (Default / Custom toggle, compact setup with Risk and Advanced folded into one-line summaries, results below, auto-scroll on phones); ⓘ help on every setting and report number (`lib/backtest/glossary.ts`); every built-in strategy has "how it works" (idea / buy / sell / when it works, `backend/analytics/strategy/details.py`) plus its exact rules as text, hidden until "Show how it works"; custom strategy builder (indicator / price / number conditions, ALL or ANY, long or intraday short, "Customize a copy" of a built-in), saved in the browser until step 4 moves it to the DB; `GET /api/strategies/indicators`; strategy rule errors return their own message; equity chart with a separate drawdown pane and Rs lakh / crore axis; dialogs sit above the phone tab bar. Tests: pytest 276, vitest 208, Playwright 59.
- Trailing defaults (2026-11-24, owner approved after a Nifty 50 5-year test): tight trailing from day one (5% or 2 x ATR) kept almost none of the profit (RSI 30/70 avg +0-2% vs +20.5% without trailing; EMA 20/50 +4% vs +66.9%), while starting the trail after +5% kept much more. So the form's trailing now starts off (strategies with their own trailing keep it), the ATR default is 3 x ATR(14) from +5% profit, and breakout strategies' ATR trailing starts after +5%. Accuracy: Realistic stays the default (its OHLC-path guess matched the 1h candles in every Nifty 50 case of the last 2 years).
- Backtest report upgrade (2026-11-24, owner feedback): custom strategy builder moved to the Phase 6 backlog (UI removed; backend still accepts custom JSON); every trade now explains itself: why it bought (the entry conditions with their values on the signal candle, e.g. "RSI(14) crossed above 30 (28.3 -> 32.3; 30)", plus the stop / target levels) and why it sold (signal with values, target, stop or trailing stop with how far it had moved, gap opens, time exit, square-off); holding period per trade (days / months / years and candles) plus average / shortest / longest; per-trade charge breakdown; charges tab as dropdowns (who charges it, how it is worked out, total and per trade, share of all charges); trades chart with numbered buy arrows, sell dots showing each result, a green / red line from entry to exit, tap to zoom on a trade, and a full-page chart at `/backtest/chart` (opens in a new tab, last run kept in the browser) with a trade list and details; train / test moved into its own tab. Engine `Trade` records initial stop, stop at exit, target, best price and gap; `backend/analytics/strategy/describe.py` and `backend/analytics/backtest/explain.py` build the text. Tests: pytest 279, vitest 207, Playwright 57.
- Positions view, tax and more brokers (2026-11-24, owner request before step 4): trades chart can show each trade as a Long / Short Position box (green target zone, red stop-loss zone, dashed exit line, label; `components/backtest/position-boxes.ts` primitive) or as lines; estimated income tax per financial year (`backend/reference/tax.py` dated rates, `backend/analytics/tax/`): STCG 15% / 20% (from 23 Jul 2024), LTCG 10% / 12.5% above the yearly exemption (Rs 1L / Rs 1.25L), intraday as speculative income at the user's slab (default 30%), STT not deductible from capital gains, set-off rules, carry forward (8 / 4 years), 4% cess; Tax tab with FY cards and rule dropdowns, after-tax return; Zerodha and Groww broker profiles. Checked on real data (BSE, RSI 30/70, 5y): FY 2025-26 STCG 11,02,507 x 20% x 1.04 = 2,29,321. Tests: pytest 291, vitest 207, Playwright 57.
- Planning (2026-11-24): steps 3-4 scope, Signal Board (v1-v3), storage budget (≥ 200 MB free), 15y daily data and the code structure agreed; written in docs/PLAN.md.
- Roadmap (2026-11-24, owner accepted): strategy scan + update checklist before step 4; slim step 4 (saved runs, multi-stock with survivorship care, Signal Board v1 + Signal Journal with manual entries and quarterly reviews); Phase 3 paper trading starts the 1-1.5 year test; owner's own strategies after Phase 4 patterns + fundamentals data. Goal: personal test first, SaaS only if the journal proves it (SEBI RA / IA rules, Angel data terms, Vercel Pro needed then).

- Step 3b (2026-11-24): strategy scan + update checklist.
  - Strategy scan: "Run all strategies on X ↗" on `/backtest` opens `/backtest/scan` (new tab, starts at once). `POST /api/backtests/scan` runs up to 12 built-in strategies per call on one stock and timeframe; candles and indicators are loaded once per call (`services/backtests.prepare` + `simulate`, shared with single runs). The page sends groups of 10 one after another with a progress bar and Stop; Angel "busy" is retried once; a timeframe without data is reported and skipped. Each strategy uses the same risk the form starts with (its own defaults, else SL 4% + target 10%), so "Open full report" (new tab, `/backtest` reads the settings from the URL and runs) gives the same numbers. Timeframes 1D / 1W / 1h / 15m (default 1D + 15m = all 60 strategies); swing and intraday in separate sections; buy & hold row (return, CAGR, price drawdown) + Nifty 50. Columns: return, CAGR, trades, win %, max DD, profit factor, after tax, train 70% / test 30%; sort by any column, "Rank on: full period / first 70%". Row dropdown: wins / losses, best / worst trade (Rs and %), holding avg / shortest / longest (candles for intraday), exit reasons, net P&L, charges, tax, Sharpe / exposure, risk used. Filters: min trades (5), win rate, max drawdown, best / worst trade, average hold, category, timeframe, profitable only. Last scan kept in the browser. Measured: 50 daily strategies on 15 years (~3,700 candles) in ~6.4 s locally.
  - Update checklist: `docs/UPDATES-CHECKLIST.md` (what, when, where to check, code, request to make). `backend/reference/verified.py` holds the last verified date and limit per source (broker charges 30 days, statutory 30, tax 120, holidays 120, index lists 200, corporate actions 60, SmartAPI 60, free tiers 90). `POST /api/cron/update-checks` builds the issue (automatic checks: holidays for this / next year, DB free space, overdue sources, Nifty 50 weights age, last candle sync; dated reminders: Budget, Finance Act, rebalancing, holidays, Muhurat, 60-day workflow rule); `update-checklist.yml` opens it on the 1st (assigned to the owner, skips if this month's is open). `/system` card "Last checked against the source" (days ago, amber when overdue).
  - Tests: pytest 300, vitest 214, Playwright 59.

- Step 3b follow-ups (2026-11-24, owner feedback): form defaults: capital Rs 1,00,000, compounding off, stop-loss / target / trailing / breakeven all start off (a strategy's own values only prefill the boxes; the report says "This strategy suggests ..." with "Run again with them"); the scan uses the same (pure buy / sell rules). "Backtest it" from a stock page after an earlier backtest now shows the new stock (the form restarts when the URL changes). Scan page redesigned: summary tiles (best return, buy & hold with how many strategies beat it, profitable, held up in test), buy & hold strip, return bars with a buy & hold marker, medals for the top 3, sort menu, cards on phones, a note when stored history is shorter than the chosen period. Fixed: the nightly sync skipped the 15y daily backfill for stocks already synced that day (`is_fresh` now says no while the older part is missing). Tests: pytest 301, vitest 215, Playwright 61.

- Scan + trades chart redesign (2026-11-24, owner feedback): trades chart shows each trade as a soft band over its holding period (green win / red loss) with a coloured top strip, entry and exit dots joined by a dashed line, result labels (toggle), stop / target zones for the selected trade or all (toggle), and a hover card (side, dates, prices, P&L, days held, exit reason); `components/backtest/trade-overlay.ts` replaces the position-box primitive. Scan results: best-return spotlight (vs buy & hold), risk vs return map (dot per strategy, buy & hold line, hover / tap tooltip), tiles with meters (profitable, beat buy & hold, held up in test), filter chips (profitable, beats buy & hold, held up in test, min trades, category, timeframe) with number filters under "More filters" and an "N on" badge, data-coverage pills per timeframe (dates, years, candles; amber when shorter than the period), buy & hold panel (CAGR, drawdown, Nifty 50, strategies above it), leaderboard with medal ranks, tags, return / win-rate / drawdown bars, Train → Test with a ✓ when both made money, detail tiles. Tests: pytest 301, vitest 217, Playwright 61.

- Scan polish (2026-11-24, owner feedback): Nifty 50 change is left out ("not enough data") when the index history starts after the stock's window (indices are backfilled last; before, a 15Y run showed the 5Y Nifty change). Layout: spotlight + stat meters left, risk vs return map right at its real pixel size (text stays 11px on any screen, fills the card height); leaderboard table from 1024px wide (cells top-aligned, separate Train 70% / Test 30% columns, fixed ✓ slot), cards below that (two per row on tablets); buy & hold panel stacks on phones. Tests: pytest 302, vitest 217, Playwright 61.

- Step 4a (2026-11-24): saved runs.
  - Every backtest is stored per user in `backtest_runs` (request, small summary, full report as zlib JSON; migration `0009`). The same request again (same stock, strategy, settings, stored candles incl. Nifty 50, reference rates and deploy) comes back instantly from this cache ("⚡ instant"). Unsaved runs are kept 30 days (refreshed on use) and at most 50 per user; saved runs have no expiry, max 200 per user. The nightly storage guard deletes expired runs; `/system` counts them under "Backtests".
  - `/backtest`: ☆ Save run, ✎ Name & notes (name, tags, notes), ⤓ Trades CSV (IST times), "★ Saved runs" link; `/backtest?open=ID` reopens a run with its form. `/backtest/runs`: Saved / Recent (30 days) tabs, search (stock, strategy, name, notes, tags), tag chips, sort (newest, return, CAGR, drawdown), cards with key numbers, open / save / edit / delete.
  - Own broker charges (`broker_profiles`): "+ Add my own broker charges" under the broker list (₹ per order or % with max / min, for delivery and intraday, DP charge); shows as "My charges: <name>" (broker `my`) in backtests and the scan.
  - API: `GET /api/backtests/runs?saved=`, `GET|PATCH|DELETE /api/backtests/runs/{id}`, `GET|PUT|DELETE /api/backtests/broker-profile`; backtest replies carry `run_id`, `saved`, `cached`; options carry `my_broker`. All scoped to the user (tests check another user gets 404 and a separate cache).
  - Tests: pytest 310, vitest 221, Playwright 65.

- Fixes (2026-11-24, owner): `/backtest/chart` on desktop is fixed to the window height, so the trade list scrolls on its own and the chart stays in place; scan and saved-run card grids get a fixed one-column base on phones (cards no longer push past the screen edge). Tests: Playwright 66 (+ chart scroll, + scan no-overflow check).

- Fixes (2026-11-24, owner): trades chart no longer catches vertical swipes on phones (page scrolls over it) and hides the hover card on small screens; `/backtest/chart` opens a trade's details in the side panel (desktop: replaces the list, scrolls on its own, ← All trades, ‹ › to step through trades; phones: shown above the list and scrolled into view), details in one column there. Tests: Playwright 68.

- Step 4b (2026-11-24): many stocks. `/backtest/multi` (link "Run this strategy on many stocks ↗" on `/backtest`): one built-in strategy (1D / 1W) on an index, sector or watchlist; `POST /api/backtests/multi` runs up to 25 stored stocks per call (never calls Angel; unstored stocks are listed as left out); the page sends batches with a progress bar and Stop. Portfolio modes: equal capital per stock (weekly lines averaged, cash before a stock starts) or shared capital with max N open positions (each stock's trades replayed in time order, a new trade gets an equal share of free cash, missed when all slots are busy, ties alphabetical; value moves on closed trades). Rupees per stock = capital / stocks (or / N) so fixed brokerage weighs right. Optional strategy's own stop / target / trailing (default pure rules). Report: portfolio return, CAGR, max drawdown, Nifty 50 over the same weeks, trades (+ missed), win rate, stocks profitable, stocks beating their buy & hold, portfolio vs Nifty chart, per-stock table / cards linked to each full report, survivorship-bias warning (index lists are today's members; dated snapshots are not available). Tests: pytest 313, vitest 224, Playwright 70.

- Many-stocks checks (2026-11-24, owner questions): split / bonus check on all 508 stored stocks (15y daily): no unadjusted jumps, Angel's history is adjusted; the run now still flags possible splits per stock. Dividends: not included in the strategy, buy & hold or Nifty 50 (price index), stated on the page; backlog item. Whole shares: each stock's price range is returned and the page warns when the rupees per stock cannot buy one share (never / at times) and suggests a total capital. Survivorship: `index_snapshots` (migration `0010`) keeps a dated copy of every index list whenever the monthly instrument upload changes it; `GET /api/indices/{symbol}/members-at?day=` returns the list in force on the period start when one exists (else today's list with the warning). Tests: pytest 316, vitest 225, Playwright 70.

- Step 4c (2026-11-24): Signal Board v1. `/board` ("Signals" in the menu): Buy / Sell tabs, board day picker (90 days kept), tiles (scanned, with signals, score 70+), filters (score 40+ / 60+ / 70+, Nifty 50 / Next 50 / Midcap 100, family, sector, search), cards with score badge, five family dots, close and change; a card opens its signals with age, the strategy's record on that stock and a backtest link. Score v1 (`backend/analytics/scoring/score.py`): 60% breadth (families with a fresh signal) + 40% strength (freshness x proven weight, 3 = full); a signal is fresh when the rule turned on in the last 5 candles. Nightly `POST /api/cron/board-batch` (resumable, last 500 daily candles, all long daily strategies, stocks not updated to the board day are skipped) writes `board_rows` / `board_days`; weekly `POST /api/cron/proven-batch` stores every strategy's full-history record per stock in `strategy_proven` (Rs 10 lakh, pure rules). Migration `0011`. Stored data only; `/system` counts it under "Patterns / screener". Measured: ~0.1 s per stock for the scan, ~2.4 s per stock for proven stats. Tests: pytest 326, vitest 227, Playwright 72.

## Code layout (2026-11-24)
- `app/`: routes only (layout, pages, globals.css, icon).
- `components/`: `layout/` (navbar, providers, theme, search palette, ticker, mobile tabs), `auth/`, `markets/`, `instrument/`, `watchlist/`, `common/` (price, colour picker), `chart/` (terminal shell `pro-chart.tsx`, `chart-cell.tsx`, side panels, symbol search, `drawings/` engine + rail + settings, `studies/` indicator dialog, legend, settings, hook).
- `lib/`: pure logic with unit tests next to it: `api.ts`, `format.ts`, `market.ts`, `color.ts`, `indicators/` (maths, catalogue, storage), `drawings/` (types, coordinates, primitives, 85 tools in `tools-*.ts`).
- `hooks/`: `live.ts`, `use-market-clock.ts`.
- `backend/`: `main.py` (app factory), `api/deps.py` + `api/routes/` (HTTP only), `core/` (config, crypto, errors, logs, rate limit), `db/` (session, models), `integrations/angel.py`, `services/` (business logic), `analytics/` (`indicators/`, `strategy/`, `backtest/` packages), `reference/` (versioned NSE / broker rates).
- `api/index.py` (Vercel entry), `migrations/`, `tests/` (pytest), `e2e/` (Playwright), `scripts/`, `data/`.
- Repo hygiene: `README.md`, locked Python deps (`requirements*.in` → `pip-compile` → `requirements*.txt`), Dependabot, `.editorconfig`, optional pre-commit hooks.
- Imports use the `@/` alias.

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
- Data updates need the owner's Angel login that day (nightly job skips otherwise; it catches up on the next run).
- Holiday list covers 2026 only: add 2027 when NSE publishes it (backend/services/holidays.py + lib/nse-holidays.json).
- Angel data quirk seen: a 15m low can be below the daily low (bad tick on Angel's side); charts show Angel's data as is.
- GitHub disables scheduled workflows after 60 days without commits.
- Vercel Hobby keeps runtime logs only ~30 min.

## Pending reminders
- Heatmap weights: full Nifty 50 list as of 2026-11-18 in `backend/services/weights.py`; refresh after NSE rebalancing (March / September). Sector heatmaps use equal weights.
- Owner will send a bull-bear logo file; current SVG mark is a placeholder.
- Owner to enable 2FA on GitHub + Vercel (secrets live there now; do it soon, at the latest before Phase 4).

## Notes
- Commits show only the owner (no AI attribution); comments short and plain.
- Credentials go only in `.env` (local), Vercel env or GitHub Secrets.
