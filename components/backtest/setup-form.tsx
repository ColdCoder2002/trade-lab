"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { endpoints } from "@/lib/api";
import { PERIOD_LABEL, SIZING_LABEL, withStrategy, type FormState } from "@/lib/backtest/form";
import type { Accuracy, BacktestOptions, Period, SizingMode, Strategy, Timeframe } from "@/lib/backtest/types";
import { Check, Label, Section, Segmented, Select, TextInput } from "@/components/backtest/fields";
import { BreakevenField, StopField, TrailingField } from "@/components/backtest/risk-fields";
import { StrategyPicker } from "@/components/backtest/strategy-picker";

const TIMEFRAMES: Timeframe[] = ["1D", "1W", "1h", "15m"];
const ACCURACY: { value: Accuracy; label: string }[] = [
  { value: "fast", label: "Fast" },
  { value: "realistic", label: "Realistic" },
  { value: "precise", label: "Precise" },
];
const ACCURACY_HINT: Record<Accuracy, string> = {
  fast: "Stops fill at their level, no slippage, SL first when unclear.",
  realistic: "Gap-open fills, OHLC path for SL + target in one candle, slippage.",
  precise: "Realistic, and stored 1h / 15m candles decide what came first.",
};

function SymbolField({ value, onChange }: { value: string; onChange: (s: string) => void }) {
  const [text, setText] = useState(value);
  const [open, setOpen] = useState(false);
  const q = text.trim();
  const res = useQuery({
    queryKey: ["search", q],
    queryFn: () => endpoints.search(q),
    enabled: open && q.length > 0,
    staleTime: 60_000,
  });
  const items = (res.data ?? []).filter((i) => i.kind === "EQ").slice(0, 8);

  return (
    <div className="relative">
      <TextInput
        aria-label="Stock"
        value={text}
        placeholder="Search a stock"
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => {
          setText(e.target.value.toUpperCase());
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && items[0]) {
            e.preventDefault();
            setText(items[0].symbol);
            onChange(items[0].symbol);
            setOpen(false);
          }
        }}
      />
      {open && items.length > 0 && (
        <ul className="absolute z-20 mt-1 max-h-60 w-full overflow-y-auto rounded-lg border border-zinc-800 bg-zinc-950 p-1 shadow-xl">
          {items.map((i) => (
            <li key={i.symbol}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setText(i.symbol);
                  onChange(i.symbol);
                  setOpen(false);
                }}
                className="flex w-full justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-zinc-900"
              >
                <span className="font-medium">{i.symbol}</span>
                <span className="truncate text-xs text-zinc-500">{i.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function SetupForm({
  form,
  setForm,
  strategies,
  options,
  busy,
  error,
  onRun,
}: {
  form: FormState;
  setForm: (f: FormState) => void;
  strategies: Strategy[];
  options: BacktestOptions;
  busy: boolean;
  error: string | null;
  onRun: () => void;
}) {
  const strategy = strategies.find((s) => s.id === form.strategyId);
  const set = (patch: Partial<FormState>) => setForm({ ...form, ...patch });
  const sizingUnit: Record<SizingMode, string> = {
    all_in: "",
    fixed_qty: "shares",
    fixed_amount: "₹",
    pct_capital: "%",
    risk: "% of capital",
  };

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        onRun();
      }}
    >
      <Section title="Strategy">
        <StrategyPicker strategies={strategies} selected={form.strategyId} onPick={(s) => setForm(withStrategy(form, s, options))} />
      </Section>

      <Section title="Market">
        <Label text="Stock">
          <SymbolField value={form.symbol} onChange={(symbol) => set({ symbol })} />
        </Label>
        <Label text="Timeframe" hint={form.timeframe === "1h" || form.timeframe === "15m" ? "Intraday (MIS)" : "Delivery (CNC)"}>
          <Segmented
            label="Timeframe"
            value={form.timeframe}
            onChange={(timeframe) => set({ timeframe })}
            options={TIMEFRAMES.map((t) => ({ value: t, label: t, disabled: !strategy?.timeframes.includes(t) }))}
          />
        </Label>
        <Label text="Period">
          <Segmented
            label="Period"
            value={form.period}
            onChange={(period: Period) => set({ period })}
            options={options.periods.map((p) => ({ value: p, label: PERIOD_LABEL[p] }))}
          />
        </Label>
        {form.period === "custom" && (
          <div className="grid grid-cols-2 gap-2">
            <Label text="From">
              <TextInput type="date" aria-label="From date" value={form.start} onChange={(e) => set({ start: e.target.value })} />
            </Label>
            <Label text="To">
              <TextInput type="date" aria-label="To date" value={form.end} onChange={(e) => set({ end: e.target.value })} />
            </Label>
          </div>
        )}
      </Section>

      <Section title="Money">
        <Label text="Capital (₹)">
          <TextInput inputMode="decimal" aria-label="Capital" value={form.capital} onChange={(e) => set({ capital: e.target.value })} />
        </Label>
        <div className="grid grid-cols-2 gap-2">
          <Label text="Position size">
            <Select
              label="Position size"
              value={form.sizingMode}
              onChange={(sizingMode) => set({ sizingMode, sizingValue: sizingMode === "risk" ? "1" : form.sizingValue })}
              options={(Object.keys(SIZING_LABEL) as SizingMode[]).map((m) => ({ value: m, label: SIZING_LABEL[m] }))}
            />
          </Label>
          {form.sizingMode !== "all_in" && (
            <Label text={`Value (${sizingUnit[form.sizingMode]})`}>
              <TextInput inputMode="decimal" aria-label="Position size value" value={form.sizingValue} onChange={(e) => set({ sizingValue: e.target.value })} />
            </Label>
          )}
        </div>
        <Check checked={form.compounding} onChange={(compounding) => set({ compounding })}>
          Compound (size from current equity)
        </Check>
        <Label text="Broker charges">
          <Select label="Broker" value={form.broker} onChange={(broker) => set({ broker })} options={options.brokers.map((b) => ({ value: b.id, label: b.name }))} />
        </Label>
      </Section>

      <Section title="Risk">
        <StopField title="Stop-loss" t={form.stopLoss} onChange={(stopLoss) => set({ stopLoss })} />
        <StopField title="Target" t={form.target} onChange={(target) => set({ target })} />
        <TrailingField t={form.trailing} onChange={(trailing) => set({ trailing })} />
        <BreakevenField t={form.breakeven} onChange={(breakeven) => set({ breakeven })} />
      </Section>

      <Section title="Execution">
        <Label text="Accuracy" hint={ACCURACY_HINT[form.accuracy]}>
          <Segmented label="Accuracy" value={form.accuracy} onChange={(accuracy) => set({ accuracy })} options={ACCURACY} />
        </Label>
        <div className="grid grid-cols-2 gap-2">
          <Label text="Slippage %">
            <TextInput inputMode="decimal" aria-label="Slippage" value={form.slippage} onChange={(e) => set({ slippage: e.target.value })} />
          </Label>
          <Label text="SL + target in one candle">
            <Select
              label="Same candle rule"
              value={form.sameBar}
              onChange={(sameBar) => set({ sameBar })}
              options={[
                { value: "path", label: "OHLC path" },
                { value: "conservative", label: "SL first" },
              ]}
            />
          </Label>
          <Label text="Cooldown after SL (bars)">
            <TextInput inputMode="numeric" aria-label="Cooldown" value={form.cooldown} onChange={(e) => set({ cooldown: e.target.value })} />
          </Label>
          <Label text="Max holding (bars)">
            <TextInput inputMode="numeric" aria-label="Max holding" placeholder="No limit" value={form.maxHold} onChange={(e) => set({ maxHold: e.target.value })} />
          </Label>
        </div>
        <Check checked={form.trainTest} onChange={(trainTest) => set({ trainTest })}>
          Train / test split (70 / 30)
        </Check>
      </Section>

      {error && (
        <p role="alert" className="text-sm text-red-400">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={busy}
        className="w-full rounded-lg bg-emerald-600 py-2.5 font-medium on-accent hover:bg-emerald-500 disabled:opacity-60"
      >
        {busy ? "Running…" : "▶ Run backtest"}
      </button>
    </form>
  );
}
