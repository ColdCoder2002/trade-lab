/** Price-action levels on the Nifty chart: groups, colours, labels and the day type. */

import type { LiveSnapshot } from "@/lib/fno/live";

export type FnoLevelPoint = { kind: string; price: string };
export type FnoDayType = { kind: "FORMING" | "TREND_UP" | "TREND_DOWN" | "RANGE"; reasons: string[] };
export type FnoLevels = {
  session: string;
  levels: FnoLevelPoint[];
  cpr: { width_pct: string; narrow: boolean } | null;
  day: FnoDayType;
};

/** A horizontal line on a chart. */
export type ChartLine = { price: number; color: string; title: string; dashed: boolean; label: boolean };

export type LevelGroup = "prev" | "or" | "cpr" | "vwap" | "oi" | "swings" | "round";

export const GROUPS: { id: LevelGroup; label: string; kinds: string[]; color: string; dashed: boolean }[] = [
  { id: "prev", label: "Previous day high / low / close", kinds: ["PDH", "PDL", "PDC"], color: "#94a3b8", dashed: false },
  { id: "or", label: "Opening range (09:15-09:30)", kinds: ["ORH", "ORL"], color: "#f59e0b", dashed: false },
  { id: "cpr", label: "CPR + pivots", kinds: ["TC", "P", "BC", "R1", "R2", "S1", "S2"], color: "#a78bfa", dashed: true },
  { id: "vwap", label: "VWAP", kinds: ["VWAP"], color: "#38bdf8", dashed: false },
  { id: "oi", label: "OI support / resistance", kinds: ["OI_RES", "OI_SUP"], color: "#f97316", dashed: true },
  { id: "swings", label: "Swing highs / lows", kinds: ["SWING_H", "SWING_L"], color: "#a1a1aa", dashed: true },
  { id: "round", label: "Round numbers (100s)", kinds: ["ROUND"], color: "#71717a80", dashed: true },
];

export const DEFAULT_ON: LevelGroup[] = ["prev", "or", "cpr", "vwap", "oi"];

const TITLE: Record<string, string> = {
  PDH: "PDH",
  PDL: "PDL",
  PDC: "PDC",
  ORH: "OR high",
  ORL: "OR low",
  TC: "TC",
  P: "Pivot",
  BC: "BC",
  R1: "R1",
  R2: "R2",
  S1: "S1",
  S2: "S2",
  VWAP: "VWAP",
  OI_RES: "OI resistance",
  OI_SUP: "OI support",
  SWING_H: "Swing high",
  SWING_L: "Swing low",
  ROUND: "",
};

const OI_SUPPORT = "#14b8a6";

/** The lines to draw for the groups that are on; OI levels come from the live chain. */
export function chartLines(data: FnoLevels | undefined, oi: { support: string | null; resistance: string | null }, on: LevelGroup[]): ChartLine[] {
  const points: FnoLevelPoint[] = [...(data?.levels ?? [])];
  if (oi.resistance) points.push({ kind: "OI_RES", price: oi.resistance });
  if (oi.support) points.push({ kind: "OI_SUP", price: oi.support });
  const out: ChartLine[] = [];
  for (const g of GROUPS) {
    if (!on.includes(g.id)) continue;
    for (const p of points) {
      if (!g.kinds.includes(p.kind)) continue;
      out.push({
        price: Number(p.price),
        color: p.kind === "OI_SUP" ? OI_SUPPORT : g.color,
        title: TITLE[p.kind] ?? p.kind,
        dashed: g.dashed,
        label: g.id !== "round",
      });
    }
  }
  return out;
}

export function dayLabel(kind: FnoDayType["kind"]): string {
  return { FORMING: "Forming", TREND_UP: "Trend up", TREND_DOWN: "Trend down", RANGE: "Range" }[kind];
}

/** Milliseconds until a few seconds after the next 5-minute candle closes. */
export function untilNextBar(nowMs: number, delayMs = 5_000): number {
  const bar = 5 * 60_000;
  return bar - (nowMs % bar) + delayMs;
}

/** Group ids read back from storage, unknown ones dropped. */
export function parseGroups(raw: string | null): LevelGroup[] {
  if (raw === null) return DEFAULT_ON;
  try {
    const v: unknown = JSON.parse(raw);
    const ids = GROUPS.map((g) => g.id);
    return Array.isArray(v) ? (v.filter((x) => ids.includes(x as LevelGroup)) as LevelGroup[]) : DEFAULT_ON;
  } catch {
    return DEFAULT_ON;
  }
}

/** What the Nifty chart needs from the live snapshot for its levels. */
export function levelContext(snap: LiveSnapshot, live: boolean) {
  return { live, vixPct: snap.vix?.change_pct ?? null, support: snap.support, resistance: snap.resistance };
}
