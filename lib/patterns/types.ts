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

export type PatternSetup = {
  symbol: string;
  patterns: string[];
  hold: number;
  entry: "next_open" | "breakout";
  exit: "hold" | "stop_target";
  rr: number;
  years: number;
};

export type PatternTrade = { entry_t: number; entry: number; exit_t: number; exit: number; ret: number; mfe: number; mae: number; outcome: "target" | "stop" | "time" };
export type Occurrence = { pattern: string; side: PatternSide; start_t: number; end_t: number; trade: PatternTrade | null };

export type PatternStat = {
  pattern: string;
  name: string;
  side: PatternSide;
  seen: number;
  trades: number;
  untriggered: number;
  win_rate: number | null;
  avg_ret: number | null;
  median_ret: number | null;
  best: number | null;
  worst: number | null;
  profit_factor: number | null;
  avg_mfe: number | null;
  avg_mae: number | null;
  edge: number | null;
  targets: number;
  stops: number;
};

export type PatternCandle = { t: number; o: number; h: number; l: number; c: number };

export type PatternToday = { pattern: string; name: string; side: PatternSide; state: string; end_t: number };

export type PatternResult = {
  symbol: string;
  name: string;
  as_of: string | null;
  years: number;
  baseline: number;
  candles: PatternCandle[];
  occurrences: Occurrence[];
  stats: PatternStat[];
  today: PatternToday[];
};

export type ScreenerRow = { symbol: string; name: string; industry: string; pattern: string; pattern_name: string; side: PatternSide; state: string };
export type Screener = { day: string | null; rows: ScreenerRow[] };
export type PatternMark = { t: number; pattern: string; name: string; side: PatternSide };
