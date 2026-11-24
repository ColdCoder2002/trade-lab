/** Shapes of /api/journal. Returns are basis points of the entry price (price change). */

export type Horizon = 5 | 10 | 20 | "exit"; // "exit": entry to the rule's exit
export type JournalEntry = {
  id: number;
  source: "system" | "manual";
  side: "bull" | "bear";
  day: string;
  symbol: string;
  score: number | null;
  strategies: string[];
  strategy_names: string[];
  reason: string;
  mood: string;
  cap: "large" | "mid" | "small" | "";
  bench: string;
  sector: string;
  sector_mood: string;
  score_version: number | null;
  rule_version: number;
  signal_close: string;
  sl_pct: string;
  target_pct: string | null;
  atr_pct: string | null;
  trail_pct: string;
  entry_day: string | null;
  entry_price: string | null;
  r5: number | null;
  r10: number | null;
  r20: number | null;
  n5: number | null;
  n10: number | null;
  n20: number | null;
  max_up: number | null;
  max_down: number | null;
  exit_day: string | null;
  exit_price: string | null;
  exit_ret: number | null;
  exit_reason: "STOP" | "TRAIL" | "TARGET" | "TIME" | null;
  held: number | null;
  status: "waiting" | "open" | "done";
};
export type JournalChange = { id: number; title: string; before: string; after: string; note: string; created_at: string };
export type PickRequest = { symbol: string; side: "bull" | "bear"; sl_pct: string | null; target_pct: string | null; reason: string };
