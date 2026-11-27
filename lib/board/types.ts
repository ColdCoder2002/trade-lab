/** Shapes of /api/board. */

export type BoardSide = "bull" | "bear";
export type BoardProven = { trades: number; win_rate_pct: number; profit_factor: number | null; return_pct: number; buy_hold_pct: number | null };
export type BoardHit = { strategy_id: string; name: string; family: string; age: number; proven: BoardProven | null };
export type BoardRow = {
  symbol: string;
  name: string;
  industry: string;
  indices: string[];
  score: number;
  families: string[];
  close: string;
  change_pct: string;
  hits: BoardHit[];
  journal_id?: number | null;
  sl_pct?: string | null;
  patterns?: string[];
};
export type BoardResponse = { day: string | null; days: string[]; side: BoardSide; score_version: number | null; stocks: number; rows: BoardRow[] };
