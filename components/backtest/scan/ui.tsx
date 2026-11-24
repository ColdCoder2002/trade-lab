"use client";

/** Small display pieces shared by the scan overview and leaderboard. */

import { CATEGORY_LABEL } from "@/lib/backtest/form";
import type { ScanResult } from "@/lib/backtest/scan";
import { money } from "@/lib/format";

export const tone = (v: string | number | null) => (v === null ? "text-zinc-500" : Number(v) >= 0 ? "text-emerald-400" : "text-red-400");
export const pct = (v: string | number | null) => (v === null ? "—" : `${Number(v) >= 0 ? "+" : "−"}${money(Math.abs(Number(v)))}%`);

const MEDALS = [
  "bg-gradient-to-br from-yellow-200 to-yellow-500 text-yellow-950 ring-yellow-400/40",
  "bg-gradient-to-br from-slate-200 to-slate-400 text-slate-900 ring-slate-300/40",
  "bg-gradient-to-br from-orange-300 to-orange-600 text-orange-950 ring-orange-400/40",
];

export function RankBadge({ i }: { i: number }) {
  if (i < 3)
    return (
      <span aria-label={`Rank ${i + 1}`} className={`inline-grid h-6 w-6 place-items-center rounded-full text-[11px] font-bold ring-2 ${MEDALS[i]}`}>
        {i + 1}
      </span>
    );
  return <span className="inline-grid h-6 w-6 place-items-center text-xs text-zinc-500">{i + 1}</span>;
}

export function Tag({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <span className={`inline-flex items-center rounded-md border border-zinc-800 bg-zinc-900/70 px-1.5 py-px text-[10px] font-medium text-zinc-400 ${className}`}>{children}</span>;
}

export function StrategyTags({ r }: { r: ScanResult }) {
  return (
    <span className="flex flex-wrap gap-1">
      <Tag>{r.timeframe}</Tag>
      <Tag>{CATEGORY_LABEL[r.category]}</Tag>
      {r.side === "short" && <Tag className="text-pink-400">Short</Tag>}
    </span>
  );
}

/** A thin 0-100% meter (win rate, drawdown, share of strategies). */
export function Meter({ value, max = 100, className = "bg-emerald-500" }: { value: number; max?: number; className?: string }) {
  const w = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div className="h-1 w-full overflow-hidden rounded-full bg-zinc-800/80" aria-hidden>
      <div className={`h-full rounded-full ${className}`} style={{ width: `${w}%` }} />
    </div>
  );
}

/** Return as a bar from a centre zero line: green right, red left; dashed blue = buy & hold. */
export function ReturnBar({ value, scale, benchmark }: { value: number; scale: number; benchmark: number | null }) {
  const w = scale ? Math.min(50, (Math.abs(value) / scale) * 50) : 0;
  const mark = benchmark !== null && scale ? 50 + Math.max(-50, Math.min(50, (benchmark / scale) * 50)) : null;
  return (
    <div className="relative h-1.5 w-full rounded-full bg-zinc-800/70" aria-hidden>
      <div
        className={`absolute top-0 h-full rounded-full ${value >= 0 ? "bg-gradient-to-r from-emerald-600 to-emerald-400" : "bg-gradient-to-l from-red-600 to-red-400"}`}
        style={value >= 0 ? { left: "50%", width: `${w}%` } : { right: "50%", width: `${w}%` }}
      />
      <div className="absolute -top-0.5 left-1/2 h-2.5 w-px bg-zinc-600" />
      {mark !== null && <div className="absolute -top-1 h-3.5 border-l-2 border-dotted border-sky-400" style={{ left: `${mark}%` }} />}
    </div>
  );
}
