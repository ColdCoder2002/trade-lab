"use client";

import { useState } from "react";

import { CATEGORY_LABEL } from "@/lib/backtest/form";
import { activeFilters, DEFAULT_FILTERS, type Filters } from "@/lib/backtest/scan";
import type { Category, Timeframe } from "@/lib/backtest/types";

const CATEGORIES = Object.keys(CATEGORY_LABEL).filter((c) => c !== "custom") as Category[];
const MIN_TRADES = ["", "5", "10", "20"] as const;

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
        on ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-300" : "border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
      }`}
    >
      {on && <span aria-hidden>✓ </span>}
      {children}
    </button>
  );
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
      <span className="w-24 shrink-0 text-[11px] uppercase tracking-wide text-zinc-500">{label}</span>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

/** A number box with a sign in front and a unit after, e.g. "≥ [ 50 ] %". */
function Bound({ label, sign, unit, value, onChange }: { label: string; sign: string; unit: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="block min-w-0 text-xs text-zinc-400">
      <span className="mb-1 block">{label}</span>
      <span className="flex items-center rounded-lg border border-zinc-800 bg-zinc-900/60 focus-within:border-emerald-500">
        <span className="pl-2.5 text-zinc-500">{sign}</span>
        <input
          inputMode="decimal"
          aria-label={label}
          placeholder="any"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full min-w-0 bg-transparent px-2 py-1.5 text-sm tabular-nums text-zinc-100 outline-none"
        />
        <span className="pr-2.5 text-zinc-500">{unit}</span>
      </span>
    </label>
  );
}

export function ScanFilters({ f, onChange, timeframes }: { f: Filters; onChange: (f: Filters) => void; timeframes: Timeframe[] }) {
  const [more, setMore] = useState(false);
  const set = (patch: Partial<Filters>) => onChange({ ...f, ...patch });
  const count = activeFilters(f);
  const extra = [f.minWinRate, f.maxDrawdown, f.minBestTrade, f.maxWorstTrade, f.holdMin, f.holdMax].filter((v) => v.trim()).length;

  return (
    <div className="space-y-3" aria-label="Filters">
      <Group label="Show">
        <Chip on={f.profitableOnly} onClick={() => set({ profitableOnly: !f.profitableOnly })}>
          Profitable
        </Chip>
        <Chip on={f.beatsBuyHold} onClick={() => set({ beatsBuyHold: !f.beatsBuyHold })}>
          Beats buy & hold
        </Chip>
        <Chip on={f.heldUp} onClick={() => set({ heldUp: !f.heldUp })}>
          Held up in test
        </Chip>
      </Group>
      <Group label="Min trades">
        {MIN_TRADES.map((n) => (
          <Chip key={n || "any"} on={f.minTrades === n} onClick={() => set({ minTrades: n })}>
            {n ? `${n}+` : "Any"}
          </Chip>
        ))}
      </Group>
      <Group label="Category">
        <Chip on={f.category === "all"} onClick={() => set({ category: "all" })}>
          All
        </Chip>
        {CATEGORIES.map((c) => (
          <Chip key={c} on={f.category === c} onClick={() => set({ category: f.category === c ? "all" : c })}>
            {CATEGORY_LABEL[c]}
          </Chip>
        ))}
      </Group>
      {timeframes.length > 1 && (
        <Group label="Timeframe">
          <Chip on={f.timeframe === "all"} onClick={() => set({ timeframe: "all" })}>
            All
          </Chip>
          {timeframes.map((t) => (
            <Chip key={t} on={f.timeframe === t} onClick={() => set({ timeframe: f.timeframe === t ? "all" : t })}>
              {t}
            </Chip>
          ))}
        </Group>
      )}

      <div className="flex flex-wrap items-center gap-3 border-t border-zinc-800/70 pt-3">
        <button type="button" onClick={() => setMore(!more)} aria-expanded={more} className="text-xs font-medium text-sky-400 hover:underline">
          {more ? "Hide number filters" : `More filters${extra ? ` (${extra})` : ""}`}
        </button>
        {count > 0 && (
          <button type="button" onClick={() => onChange(DEFAULT_FILTERS)} className="text-xs text-zinc-400 hover:text-zinc-200">
            Reset filters
          </button>
        )}
      </div>
      {more && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
          <Bound label="Win rate" sign="≥" unit="%" value={f.minWinRate} onChange={(minWinRate) => set({ minWinRate })} />
          <Bound label="Max drawdown" sign="≤" unit="%" value={f.maxDrawdown} onChange={(maxDrawdown) => set({ maxDrawdown })} />
          <Bound label="Best trade" sign="≥ +" unit="%" value={f.minBestTrade} onChange={(minBestTrade) => set({ minBestTrade })} />
          <Bound label="Worst trade" sign="≥ −" unit="%" value={f.maxWorstTrade} onChange={(maxWorstTrade) => set({ maxWorstTrade })} />
          <Bound label="Avg hold from" sign="≥" unit="days" value={f.holdMin} onChange={(holdMin) => set({ holdMin })} />
          <Bound label="Avg hold up to" sign="≤" unit="days" value={f.holdMax} onChange={(holdMax) => set({ holdMax })} />
        </div>
      )}
    </div>
  );
}
