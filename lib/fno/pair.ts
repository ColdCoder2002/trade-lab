// A straddle / strangle's exit, shared by the page and the live watcher (the server's rule is
// PairRule in backend/fno/backtest/strategy.py). Prices are the two premiums added up.

export type PairRule = {
  stop_pct: number; // sold when down this much from the entry
  arm_pct: number; // once up this much ...
  give_pct: number; // ... sold when this share of the best profit is gone
};

/** Both are sold at or under this price. */
export function pairFloor(entry: number, peak: number, r: PairRule): number {
  if (peak >= (entry * (100 + r.arm_pct)) / 100) return peak - ((peak - entry) * r.give_pct) / 100;
  return (entry * (100 - r.stop_pct)) / 100;
}
