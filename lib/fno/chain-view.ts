import { oiChange, type ChainRow, type OptionSide, type PrevOi } from "@/lib/fno/live";

// ---------- OI bar ----------

/** Parts of an OI bar, as fractions of the biggest OI in the window: `base` is yesterday's OI
 * that is still open, `added` the OI built today, `cut` the OI closed today (drawn hollow). */
export type OiBar = { base: number; added: number; cut: number };

export function oiBar(q: OptionSide | null, prev: PrevOi | undefined, max: number): OiBar {
  if (!q || max <= 0) return { base: 0, added: 0, cut: 0 };
  const c = oiChange(q, prev);
  const now = q.oi / max;
  if (!c) return { base: now, added: 0, cut: 0 };
  if (c.chg >= 0) return { base: (q.oi - c.chg) / max, added: c.chg / max, cut: 0 };
  return { base: now, added: 0, cut: -c.chg / max };
}

/** Biggest of today's OI and yesterday's, so a hollow "cut" part never runs past the cell. */
export function oiMax(rows: ChainRow[], prev: PrevOi | undefined): number {
  let m = 0;
  for (const r of rows) {
    for (const q of [r.ce, r.pe]) {
      if (!q) continue;
      m = Math.max(m, q.oi, prev?.available ? (prev.oi[q.token] ?? 0) : 0);
    }
  }
  return m;
}

/** Put OI over call OI at one strike. */
export function strikePcr(row: ChainRow): number | null {
  const ce = row.ce?.oi ?? 0;
  const pe = row.pe?.oi ?? 0;
  return ce > 0 ? pe / ce : null;
}

// ---------- columns ----------

export const COLUMNS = [
  { key: "oi", label: "OI" },
  { key: "chg", label: "ΔOI" },
  { key: "vol", label: "Volume" },
  { key: "iv", label: "IV" },
  { key: "delta", label: "Delta" },
  { key: "pct", label: "Chg%" },
] as const;
export type ColumnKey = (typeof COLUMNS)[number]["key"];
export const COLUMNS_KEY = "tl.fno.cols.v1";
export const DEFAULT_COLUMNS: ColumnKey[] = ["oi"];

/** Saved columns in the fixed order above; unknown keys are dropped. */
export function parseColumns(raw: string | null): ColumnKey[] {
  if (raw === null) return DEFAULT_COLUMNS;
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return DEFAULT_COLUMNS;
    return COLUMNS.map((c) => c.key).filter((k) => v.includes(k));
  } catch {
    return DEFAULT_COLUMNS;
  }
}

export function toggleColumn(cols: ColumnKey[], key: ColumnKey): ColumnKey[] {
  const on = cols.includes(key) ? cols.filter((k) => k !== key) : [...cols, key];
  return COLUMNS.map((c) => c.key).filter((k) => on.includes(k));
}

// ---------- order box ----------

export const MAX_LOTS = 100;

export function clampLots(n: number): number {
  if (!Number.isFinite(n)) return 1;
  return Math.min(MAX_LOTS, Math.max(1, Math.floor(n)));
}

/** Premium for a number of lots, in rupees with paise. */
export function orderValue(price: number, lots: number, lotSize: number): number {
  return Math.round(price * clampLots(lots) * lotSize * 100) / 100;
}

// ---------- exits (stop loss, target, trailing stop loss) ----------

export type Exits = { sl: number | null; target: number | null; trail: number | null };

/** Problems with the exits of an order at `entry`; empty when it can go. A buy needs its stop
 * below the entry and its target above; a sell the other way round. */
export function checkExits(action: "buy" | "sell", entry: number, x: Exits): string[] {
  const bad: string[] = [];
  if (!(entry > 0)) return ["Enter a price above 0."];
  const buy = action === "buy";
  if (x.sl !== null) {
    if (!(x.sl > 0)) bad.push("Stop loss must be above 0.");
    else if (buy ? x.sl >= entry : x.sl <= entry) bad.push(`Stop loss must be ${buy ? "below" : "above"} ${entry.toFixed(2)}.`);
  }
  if (x.target !== null && (buy ? x.target <= entry : x.target >= entry || x.target <= 0)) {
    bad.push(`Target must be ${buy ? "above" : "below"} ${entry.toFixed(2)}${buy ? "" : " and above 0"}.`);
  }
  if (x.trail !== null) {
    if (x.sl === null) bad.push("Trailing needs a stop loss.");
    else if (!(x.trail > 0)) bad.push("Trailing step must be above 0.");
  }
  return bad;
}

/** Profit (+) or loss (−) in rupees if the order exits at `exit`. */
export function exitPnl(action: "buy" | "sell", entry: number, exit: number, qty: number): number {
  const per = action === "buy" ? exit - entry : entry - exit;
  return Math.round(per * qty * 100) / 100;
}

export type TrailUnit = "pts" | "rs";

/** A trailing step typed in points or in rupees for the whole position, as premium points. */
export function trailPoints(value: number, unit: TrailUnit, qty: number): number {
  if (unit === "pts" || qty <= 0) return value;
  return Math.round((value / qty) * 100) / 100;
}

/** The same step in the other unit, for the hint next to the box. */
export function trailOther(value: number, unit: TrailUnit, qty: number): number {
  return unit === "pts" ? Math.round(value * qty * 100) / 100 : trailPoints(value, "rs", qty);
}

export type LevelUnit = "price" | "pts" | "rs";
type LevelKind = "stop" | "target";

const r2 = (v: number) => Math.round(v * 100) / 100;

/** A stop / target typed as a price, as points from the entry or as rupees for the whole
 * position, as its price level (on the 0.05 tick). A long stop sits below the entry, a short
 * one above; targets the other way. */
export function levelToPrice(value: number, unit: LevelUnit, kind: LevelKind, long: boolean, avg: number, qty: number): number {
  if (unit === "price") return value;
  const pts = unit === "pts" || qty <= 0 ? value : value / qty;
  const away = (kind === "stop") === long ? -pts : pts;
  return Math.round((avg + away) * 20) / 20;
}

/** A price level shown in another unit (points or rupees away from the entry). */
export function levelFromPrice(price: number, unit: LevelUnit, kind: LevelKind, long: boolean, avg: number, qty: number): number {
  if (unit === "price") return price;
  const pts = (kind === "stop") === long ? avg - price : price - avg;
  return unit === "pts" ? r2(pts) : r2(pts * qty);
}
