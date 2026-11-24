"use client";

import { CATEGORY_LABEL } from "@/lib/backtest/form";
import { DEFAULT_FILTERS, SCAN_TIMEFRAMES, type Filters } from "@/lib/backtest/scan";
import type { Category, Timeframe } from "@/lib/backtest/types";
import { Check, Label, Select, TextInput } from "@/components/backtest/fields";

const CATEGORIES = Object.keys(CATEGORY_LABEL).filter((c) => c !== "custom") as Category[];

function NumField({ text, value, onChange, placeholder }: { text: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <Label text={text}>
      <TextInput inputMode="decimal" aria-label={text} placeholder={placeholder ?? "any"} value={value} onChange={(e) => onChange(e.target.value)} />
    </Label>
  );
}

export function ScanFilters({ f, onChange }: { f: Filters; onChange: (f: Filters) => void }) {
  const set = (patch: Partial<Filters>) => onChange({ ...f, ...patch });
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <NumField text="Min trades" value={f.minTrades} onChange={(minTrades) => set({ minTrades })} />
        <NumField text="Min win rate %" value={f.minWinRate} onChange={(minWinRate) => set({ minWinRate })} />
        <NumField text="Max drawdown %" value={f.maxDrawdown} onChange={(maxDrawdown) => set({ maxDrawdown })} />
        <NumField text="Best trade at least +%" value={f.minBestTrade} onChange={(minBestTrade) => set({ minBestTrade })} />
        <NumField text="Worst trade no worse than -%" value={f.maxWorstTrade} onChange={(maxWorstTrade) => set({ maxWorstTrade })} />
        <NumField text="Avg hold from (days)" value={f.holdMin} onChange={(holdMin) => set({ holdMin })} />
        <NumField text="Avg hold up to (days)" value={f.holdMax} onChange={(holdMax) => set({ holdMax })} />
        <Label text="Category">
          <Select
            label="Category"
            value={f.category}
            onChange={(category: Category | "all") => set({ category })}
            options={[{ value: "all" as const, label: "All" }, ...CATEGORIES.map((c) => ({ value: c, label: CATEGORY_LABEL[c] }))]}
          />
        </Label>
        <Label text="Timeframe">
          <Select
            label="Timeframe filter"
            value={f.timeframe}
            onChange={(timeframe: Timeframe | "all") => set({ timeframe })}
            options={[{ value: "all" as const, label: "All" }, ...SCAN_TIMEFRAMES.map((t) => ({ value: t, label: t }))]}
          />
        </Label>
        <div className="flex items-end pb-2">
          <Check checked={f.profitableOnly} onChange={(profitableOnly) => set({ profitableOnly })}>
            Profitable only
          </Check>
        </div>
      </div>
      <button type="button" onClick={() => onChange(DEFAULT_FILTERS)} className="text-xs text-sky-400 hover:underline">
        Reset filters
      </button>
    </div>
  );
}
