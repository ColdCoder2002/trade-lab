/** F&O data health: types and display helpers. */
export type SeriesHealth = {
  name: string;
  interval: string;
  first: string | null;
  last: string | null;
  candles: number;
  kb: number;
  stale: boolean;
};

export type OptionsHealth = {
  contracts: number;
  days: number;
  first: string | null;
  last: string | null;
  kb: number;
  stale: boolean;
};

export type ChainHealth = {
  underlying: string;
  count: number;
  lot_size: number | null;
  strike_step: string | null;
  futures: string[];
  option_expiries: string[];
  updated: string | null;
  stale: boolean;
};

export type FnoDataHealth = {
  last_session: string;
  series: SeriesHealth[];
  options: OptionsHealth;
  contracts: ChainHealth[];
  total_kb: number;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12-08" -> "8 Dec 2026" (dates are IST calendar days, no time zone shift). */
export function day(iso: string | null): string {
  if (!iso) return "—";
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

export function size(kb: number): string {
  return kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${Math.round(kb)} KB`;
}

const INTERVAL_LABEL: Record<string, string> = { "1m": "1 minute", "5m": "5 minute", "1d": "Daily" };

export function intervalLabel(i: string): string {
  return INTERVAL_LABEL[i] ?? i;
}

export function strikeStep(step: string | null): string {
  return step === null ? "—" : String(Number(step));
}
