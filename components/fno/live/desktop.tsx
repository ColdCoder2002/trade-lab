"use client";

import type { LowerLine } from "@/components/fno/chart/fno-chart";
import { Signed } from "@/components/fno/live/bits";
import type { FnoPaperApi } from "@/hooks/use-fno-paper";
import {
  compact,
  f0,
  f2,
  fixed,
  oiChange,
  pc,
  type FnoChart as ChartData,
  type LiveSnapshot,
  type OptionSide,
  type PrevOi,
} from "@/lib/fno/live";

export type LiveProps = {
  snap: LiveSnapshot;
  prevOi: PrevOi | undefined;
  updatedAt: number;
  now: number;
  live: boolean;
  failed: boolean;
  slowed: boolean;
  onExpiry: (e: string) => void;
  /** The F&O paper wallet: positions, orders, today's P&L, placing. */
  paper: FnoPaperApi;
};

const NUM = "font-fmono tabular-nums";

/** PCR, max pain, straddle and the OI support / resistance, above the chain. */
export function SnapStats({ snap }: { snap: LiveSnapshot }) {
  const cell = (label: string, v: React.ReactNode) => (
    <div className="flex flex-col">
      <span className="text-[10px] font-medium uppercase tracking-[.08em] text-f-z">{label}</span>
      <span className={`${NUM} mt-0.5 text-[15px] font-bold`}>{v}</span>
    </div>
  );
  return (
    <div className="grid flex-none grid-cols-5 gap-2 border-b border-f-ln px-3 py-2" data-testid="fno-stats">
      {cell("PCR", snap.pcr ?? "—")}
      {cell("Max pain", f0(snap.max_pain))}
      {cell("Straddle", f2(snap.straddle))}
      {cell("Support", <span className="text-f-pe">{f0(snap.support)}</span>)}
      {cell("Resist.", <span className="text-f-ce">{f0(snap.resistance)}</span>)}
    </div>
  );
}

const LOWER = [
  { key: "oi", label: "OI", digits: 0 },
  { key: "iv", label: "IV", digits: 2 },
  { key: "delta", label: "Δ", digits: 2 },
  { key: "theta", label: "Θ", digits: 2 },
] as const;
export type LowerKey = (typeof LOWER)[number]["key"];

export function lowerLine(data: ChartData | undefined, key: LowerKey): LowerLine | null {
  if (!data || data.kind === "INDEX") return null;
  const spec = LOWER.find((l) => l.key === key) ?? LOWER[0];
  if (key === "oi") return { label: spec.label, digits: 0, points: data.oi };
  const points = data.greeks.flatMap((g) => (g[key] === null ? [] : [{ t: g.t, v: g[key] as number }]));
  return { label: spec.label, digits: spec.digits, points };
}

export function LowerPicker({ value, onChange }: { value: LowerKey; onChange: (k: LowerKey) => void }) {
  return (
    <div className="flex gap-0.5 rounded-[7px] bg-f-pn2 p-0.5" role="group" aria-label="Line under the chart">
      {LOWER.map((l) => (
        <button
          key={l.key}
          type="button"
          aria-pressed={value === l.key}
          onClick={() => onChange(l.key)}
          className={`rounded-[5px] px-2 py-1 text-[11px] font-bold transition-colors ${value === l.key ? "bg-f-am text-f-on" : "text-f-mu hover:text-f-tx"}`}
        >
          {l.label}
        </button>
      ))}
    </div>
  );
}

export function OptionStats({ q, oi }: { q: OptionSide; oi: ReturnType<typeof oiChange> }) {
  return (
    <div className="flex flex-wrap gap-x-2 font-fmono text-[11px]">
      <span className="text-f-z">OI</span>
      <span>{compact(q.oi)}</span>
      {oi && <Signed value={oi.chg}>{pc(oi.pct)}</Signed>}
      <span className="ml-2 text-f-z">IV</span>
      <span>{fixed(q.iv, 2)}</span>
      <span className="ml-2 text-f-z">Δ</span>
      <span>{fixed(q.delta, 2)}</span>
      <span className="ml-2 text-f-z">Θ</span>
      <span>{fixed(q.theta, 2)}</span>
    </div>
  );
}
