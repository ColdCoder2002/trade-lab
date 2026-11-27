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

export type StopKind = "pattern_atr" | "pattern" | "swing" | "atr" | "pct" | "none";
export type TargetKind = "rr" | "atr" | "pct" | "swing" | "none";

export type PatternSetup = {
  symbol: string;
  patterns: string[];
  hold: number;
  entry: "next_open" | "breakout";
  sl: StopKind;
  sl_value: number;
  target: TargetKind;
  target_value: number;
  breakeven: boolean;
  years: number;
  capital: number;
  risk_pct: number;
};

export type ChargesDetail = { brokerage: string; stt: string; exchange: string; sebi: string; stamp: string; gst: string; dp: string; total: string };
export type Outcome = "target" | "stop" | "breakeven" | "time";
export type SkipReason = "neutral" | "untriggered" | "too_wide" | "no_atr" | "no_room";

export type PatternTrade = {
  entry_t: number;
  entry: number;
  exit_t: number;
  exit: number;
  ret: number;
  mfe: number;
  mae: number;
  outcome: Outcome;
  stop: number | null;
  target: number | null;
  atr: number | null;
  r: number | null;
  bars: number;
  days: number;
  ambiguous: boolean;
  qty: number;
  gross: string;
  charges: ChargesDetail;
  net: string;
  net_pct: string;
};
export type Occurrence = { pattern: string; side: PatternSide; start_t: number; end_t: number; trade: PatternTrade | null; skipped: SkipReason | null };

export type PatternMoney = {
  trades: number;
  wins: number;
  losses: number;
  win_rate: string | null;
  gross_profit: string;
  gross_loss: string;
  net: string;
  charges: string;
  avg_win: string | null;
  avg_loss: string | null;
  expectancy: string | null;
  profit_factor: string | null;
  max_drawdown: string;
  longest_losing_streak: number;
  avg_bars: string | null;
  avg_days: string | null;
};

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
  too_wide: number;
  avg_r: number | null;
  avg_bars: number | null;
  targets: number;
  stops: number;
  breakevens: number;
  time_exits: number;
  money: PatternMoney;
};

export type PatternCandle = { t: number; o: number; h: number; l: number; c: number };

export type PatternToday = { pattern: string; name: string; side: PatternSide; state: string; end_t: number };

export type PatternResult = {
  symbol: string;
  name: string;
  as_of: string | null;
  years: number;
  capital: string;
  risk_pct: string;
  baseline: number;
  candles: PatternCandle[];
  occurrences: Occurrence[];
  stats: PatternStat[];
  today: PatternToday[];
};

export type ScreenerRow = { symbol: string; name: string; industry: string; pattern: string; pattern_name: string; side: PatternSide; state: string };
export type Screener = { day: string | null; rows: ScreenerRow[] };
export type PatternMark = { t: number; pattern: string; name: string; side: PatternSide };
