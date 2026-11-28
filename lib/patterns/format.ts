/** Small formatters shared by the Pattern Lab parts. */

import type { Occurrence, PatternSide } from "@/lib/patterns/types";
import { SKIP_SHORT } from "@/lib/patterns/view";

export const date = (t: number) => new Date(t * 1000).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "2-digit", timeZone: "Asia/Kolkata" });

export const pct = (v: number | null | undefined, sign = true) => (v === null || v === undefined ? "—" : `${sign && v > 0 ? "+" : ""}${v.toFixed(2)}%`);

export const tone = (v: number | null | undefined) => (v === null || v === undefined ? "text-zinc-400" : v > 0 ? "text-emerald-400" : v < 0 ? "text-rose-400" : "text-zinc-300");

/** Colour of the move after a pattern: green when it went the pattern's way, red when not. */
export function moveTone(side: PatternSide, v: number | null): string {
  if (v === null || v === 0 || side === "neutral") return "text-zinc-300";
  return (side === "bull") === v > 0 ? "text-emerald-400" : "text-rose-400";
}

/** Why an appearance has no trade, with the numbers when the target was too close. */
export function notTakenReason(o: Pick<Occurrence, "skipped" | "target_gap">, minTarget?: number): string {
  if (!o.skipped) return "too recent";
  if (o.skipped === "too_close" && o.target_gap != null) return `target too close (${o.target_gap.toFixed(2)}% away${minTarget ? `, min ${minTarget}%` : ""})`;
  return SKIP_SHORT[o.skipped] ?? o.skipped;
}
