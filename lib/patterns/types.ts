/** Shapes of /api/patterns. */

export type PatternSide = "bull" | "bear" | "neutral";

export type PatternInfo = {
  id: string;
  name: string;
  side: PatternSide;
  bars: number;
  kind: "reversal" | "continuation" | "indecision";
  about: string;
  shape: number[][]; // [open, high, low, close] on a 0-100 scale
};

/** The 7 confirmations, measured at the close of the pattern's last candle. `ok` is pass /
 * fail / no data (null) in the order volume, delivery, candle, trend, level, rsi, market. */
export type Checks = {
  n: number;
  ok: (boolean | null)[];
  volume?: number | null;
  delivery?: number | null;
  delivery_pct?: number | null;
  candle?: number | null;
  close?: number | null;
  dma?: number | null;
  level?: number | null;
  level_away?: number | null;
  rsi?: number | null;
  market?: number | null;
};
export type CheckLimits = { volume_x: number; delivery_x: number; candle_x: number; level_pct: number; rsi_bull_max: number; rsi_bear_min: number; market_days: number };

export type PatternSetup = { symbol: string; patterns: string[]; years: number };

export type Outcome = "target" | "stop" | "trail" | "time" | "open";
export type SkipReason = "neutral" | "bearish" | "no_target" | "no_room" | "untriggered" | "gap" | "too_wide" | "no_atr" | "too_close";

/** `ret` is after charges and slippage, `gross` before them (both % of the entry). */
export type PatternTrade = { entry_t: number; entry: number; exit_t: number; exit: number; ret: number; gross?: number; mfe: number; mae: number; outcome: Outcome; stop: number | null; target: number | null; bars: number; days: number };
export type Occurrence = { pattern: string; side: PatternSide; start_t: number; end_t: number; after: number | null; trade: PatternTrade | null; skipped: SkipReason | null; target_gap?: number | null; checks?: Checks | null };

/** The 4 ways a pattern is traded: A = next day's open, B = breakout above the pattern's high;
 * 1 = target or SL, 2 = trailing SL. */
export type ApproachCode = "A1" | "A2" | "B1" | "B2";
export type ApproachInfo = { code: ApproachCode; name: string; how: string; alerts: boolean };
export type ApproachHit = { trade: PatternTrade | null; skipped: SkipReason | null; target_gap?: number | null };

export type PatternStat = {
  pattern: string;
  name: string;
  side: PatternSide;
  seen: number;
  trades: number;
  wins: number;
  losses: number;
  open: number;
  win_rate: number | null;
  avg_ret: number | null;
  avg_win: number | null;
  avg_loss: number | null;
  best: number | null;
  worst: number | null;
  avg_bars: number | null;
  profit_factor?: number | null;
  targets: number;
  stops: number;
  trails?: number;
  time_exits?: number;
  not_taken: Partial<Record<SkipReason, number>>;
  up_after: number;
  down_after: number;
};

export type PatternCandle = { t: number; o: number; h: number; l: number; c: number };

export type PatternToday = { pattern: string; name: string; side: PatternSide; state: string; end_t: number; broke_t?: number | null };

/** What /api/patterns/backtest sends: every appearance with its trade under each approach. */
export type RunOccurrence = Omit<Occurrence, "trade" | "skipped" | "target_gap"> & { by: Record<ApproachCode, ApproachHit> };
export type PatternRun = {
  symbol: string;
  name: string;
  as_of: string | null;
  years: number;
  candles: PatternCandle[];
  occurrences: RunOccurrence[];
  stats: Record<ApproachCode, PatternStat[]>;
  today: PatternToday[];
  approaches: ApproachInfo[];
  rule?: string;
  min_target_r?: number;
  limits?: CheckLimits;
};

/** One approach's view of a run, the shape the Lab's parts draw. */
export type PatternResult = {
  symbol: string;
  name: string;
  as_of: string | null;
  years: number;
  candles: PatternCandle[];
  occurrences: Occurrence[];
  stats: PatternStat[];
  today: PatternToday[];
  rule?: string;
  min_target_r?: number;
  limits?: CheckLimits;
};

export type ScreenerRow = { symbol: string; name: string; industry: string; pattern: string; pattern_name: string; side: PatternSide; state: string };
export type Screener = { day: string | null; rows: ScreenerRow[] };
/** `record` false: a timeframe without a tested track record (only daily candles have one). */
export type PatternMark = { t: number; pattern: string; name: string; side: PatternSide; after?: number | null; trade?: PatternTrade | null; skipped?: SkipReason | null; target_gap?: number | null; record?: boolean };

/** A bullish pattern's record on one stock under the alert rule (B1, whole history, weekly job).
 * `rank` 1..5: one of the stock's top patterns; `fails` says why the others are not. */
export type EdgeFail = "few_trades" | "losing" | "low_pf" | "not_better_than_random" | "recent_weak";
export type EdgeRow = { pattern: string; name: string; rank: number | null; qualified: boolean; trades: number; wins: number; win_rate: number; avg: number; avg_win: number | null; avg_loss: number | null; profit_factor: number | null; recent_trades: number; recent_avg: number | null; beats: number | null; fails: EdgeFail[] };
export type StockEdges = { symbol: string; updated: string | null; since: string | null; baseline: number | null; baseline_trades: number; min_trades: number; min_profit_factor: number; min_recent: number; rows: EdgeRow[] };

export type LiveState = "forming" | "formed" | "confirmed" | "triggered";
export type LiveRow = { symbol: string; name: string; industry: string; pattern: string; pattern_name: string; side: PatternSide; state: LiveState; day: string; formed?: string; cap?: "large" | "mid" | "small" | ""; watch?: boolean; checks?: Checks | null; edge?: EdgeRow | null; tf?: "1d" | "1w" };
export type MiniBar = { t: string; o: number; h: number; low: number; c: number };
export type LivePatterns = { market_open: boolean; days: string[]; rows: LiveRow[]; watch_outside?: number; mini?: Record<string, MiniBar[]>; mini_week?: Record<string, MiniBar[]>; limits?: CheckLimits };
