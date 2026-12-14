"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { endpoints } from "@/lib/api";
import { PERIOD_LABEL, SIZING_LABEL, stopText, trailText, type FormState } from "@/lib/backtest/form";
import type { Accuracy, BacktestOptions, Period, SizingMode, Strategy, Timeframe } from "@/lib/backtest/types";
import { Check, Collapsible, Label, Segmented, Select, TextInput } from "@/components/backtest/fields";
import { BrokerSheet } from "@/components/backtest/broker-sheet";
import { Info } from "@/components/backtest/info";
import { BreakevenField, StopField, TrailingField } from "@/components/backtest/risk-fields";

const TIMEFRAMES: Timeframe[] = ["1D", "1W", "1h", "15m"];
const ACCURACY: { value: Accuracy; label: string }[] = [
  { value: "fast", label: "Fast" },
  { value: "realistic", label: "Realistic" },
  { value: "precise", label: "Precise" },
];
const UNIT: Record<SizingMode, string> = { all_in: "", fixed_qty: "shares", fixed_amount: "₹", pct_capital: "%", risk: "% risked" };

export function SymbolField({ value, onChange }: { value: string; onChange: (s: string) => void }) {
  const [text, setText] = useState(value);
  const [open, setOpen] = useState(false);
  const q = text.trim();
  const res = useQuery({ queryKey: ["search", q], queryFn: () => endpoints.search(q), enabled: open && q.length > 0, staleTime: 60_000 });
  const items = (res.data ?? []).filter((i) => i.kind === "EQ").slice(0, 8);
  const pick = (symbol: string) => {
    setText(symbol);
    onChange(symbol);
    setOpen(false);
  };

  return (
    <div className="relative">
      <TextInput
        aria-label="Stock"
        value={text}
        placeholder="Search a stock"
        onFocus={() => setOpen(true)}
        onBlur={() => {
          setTimeout(() => setOpen(false), 150);
          if (text.trim()) onChange(text.trim());
        }}
        onChange={(e) => {
          setText(e.target.value.toUpperCase());
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && items[0]) {
            e.preventDefault();
            pick(items[0].symbol);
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
                onClick={() => pick(i.symbol)}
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


export function riskSummary(f: FormState): string {
  return [
    f.stopLoss.on ? `SL ${stopText(f.stopLoss.value)}` : "No SL",
    f.target.on ? `Target ${stopText(f.target.value)}` : "No target",
    f.trailing.on ? `Trail ${trailText(f.trailing.value)}` : "No trailing",
    f.breakeven.on ? `Breakeven +${f.breakeven.value.trigger_pct}%` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

function advancedSummary(f: FormState): string {
  return [
    f.accuracy[0].toUpperCase() + f.accuracy.slice(1),
    `slippage ${f.slippage}%`,
    f.sameBar === "path" ? "OHLC path" : "SL first",
    Number(f.cooldown) ? `cooldown ${f.cooldown}` : null,
    f.maxHold ? `max hold ${f.maxHold}` : null,
    f.trainTest ? "train/test" : null,
    f.compounding ? "compounding" : "fixed size",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Built-in broker plans plus the user's own ("My charges"), with an editor for it. */
export function BrokerPicker({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: BacktestOptions }) {
  const [editing, setEditing] = useState(false);
  const mine = options.my_broker;
  const list = [...options.brokers.map((b) => ({ value: b.id, label: b.name })), ...(mine ? [{ value: "my", label: `My charges: ${mine.name}` }] : [])];
  return (
    <div className="space-y-1">
      <Select label="Broker" value={value} onChange={onChange} options={list} />
      <button type="button" onClick={() => setEditing(true)} className="tap text-[11px] text-sky-400 hover:underline">
        {mine ? "Edit my charges" : "+ Add my own broker charges"}
      </button>
      {editing && (
        <BrokerSheet
          current={mine}
          onClose={() => setEditing(false)}
          onSaved={(exists) => {
            setEditing(false);
            if (exists) onChange("my");
            else if (value === "my") onChange(options.default_broker);
          }}
        />
      )}
    </div>
  );
}

export function SetupPanel({
  form,
  setForm,
  strategy,
  strategyPicker,
  options,
  busy,
  error,
  onRun,
  scanLink,
}: {
  form: FormState;
  setForm: (f: FormState) => void;
  strategy: Strategy | undefined;
  strategyPicker: React.ReactNode;
  options: BacktestOptions;
  busy: boolean;
  error: string | null;
  onRun: () => void;
  scanLink: string;
}) {
  const [openRisk, setOpenRisk] = useState(false);
  const [openAdv, setOpenAdv] = useState(false);
  const set = (patch: Partial<FormState>) => setForm({ ...form, ...patch });
  const intraday = form.timeframe === "1h" || form.timeframe === "15m";

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        onRun();
      }}
    >
      {strategyPicker}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="col-span-2 md:col-span-1">
          <Label text="Stock" term="stock">
            <SymbolField value={form.symbol} onChange={(symbol) => set({ symbol })} />
          </Label>
        </div>
        <div className="col-span-2 md:col-span-1">
          <Label text="Timeframe" term="timeframe" hint={intraday ? "Intraday (MIS)" : "Delivery (CNC)"}>
            <Segmented
              label="Timeframe"
              value={form.timeframe}
              onChange={(timeframe) => set({ timeframe })}
              options={TIMEFRAMES.map((t) => ({ value: t, label: t, disabled: !strategy?.timeframes.includes(t) }))}
            />
          </Label>
        </div>
        <div className="col-span-2">
          <Label text="Period" term="period">
            <Segmented
              label="Period"
              value={form.period}
              onChange={(period: Period) => set({ period })}
              options={options.periods.map((p) => ({ value: p, label: PERIOD_LABEL[p] }))}
            />
          </Label>
        </div>
        {form.period === "custom" && (
          <>
            <Label text="From">
              <TextInput type="date" aria-label="From date" value={form.start} onChange={(e) => set({ start: e.target.value })} />
            </Label>
            <Label text="To">
              <TextInput type="date" aria-label="To date" value={form.end} onChange={(e) => set({ end: e.target.value })} />
            </Label>
          </>
        )}
        <Label text="Capital (₹)" term="capital">
          <TextInput inputMode="decimal" aria-label="Capital" value={form.capital} onChange={(e) => set({ capital: e.target.value })} />
        </Label>
        <Label text="Position size" term="sizing">
          <Select
            label="Position size"
            value={form.sizingMode}
            onChange={(sizingMode) => set({ sizingMode, sizingValue: sizingMode === "risk" ? "1" : form.sizingValue })}
            options={(Object.keys(SIZING_LABEL) as SizingMode[]).map((m) => ({ value: m, label: SIZING_LABEL[m] }))}
          />
        </Label>
        {form.sizingMode !== "all_in" && (
          <Label text={`Size (${UNIT[form.sizingMode]})`}>
            <TextInput inputMode="decimal" aria-label="Position size value" value={form.sizingValue} onChange={(e) => set({ sizingValue: e.target.value })} />
          </Label>
        )}
        <Label text="Broker charges" term="broker">
          <BrokerPicker value={form.broker} onChange={(broker) => set({ broker })} options={options} />
        </Label>
      </div>

      <Collapsible title="Risk" summary={riskSummary(form)} open={openRisk} onToggle={() => setOpenRisk(!openRisk)}>
        <div className="grid gap-4 md:grid-cols-2">
          <StopField title="Stop-loss" term="stopLoss" t={form.stopLoss} onChange={(stopLoss) => set({ stopLoss })} />
          <StopField title="Target" term="target" t={form.target} onChange={(target) => set({ target })} />
          <TrailingField t={form.trailing} onChange={(trailing) => set({ trailing })} />
          <BreakevenField t={form.breakeven} onChange={(breakeven) => set({ breakeven })} />
        </div>
      </Collapsible>

      <Collapsible title="Advanced" summary={advancedSummary(form)} open={openAdv} onToggle={() => setOpenAdv(!openAdv)}>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div className="col-span-2">
            <Label text="Accuracy" term="accuracy">
              <Segmented label="Accuracy" value={form.accuracy} onChange={(accuracy) => set({ accuracy })} options={ACCURACY} />
            </Label>
          </div>
          <Label text="Slippage %" term="slippage">
            <TextInput inputMode="decimal" aria-label="Slippage" value={form.slippage} onChange={(e) => set({ slippage: e.target.value })} />
          </Label>
          <Label text="SL + target in one candle" term="sameBar">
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
          <Label text="Cooldown after SL" term="cooldown">
            <TextInput inputMode="numeric" aria-label="Cooldown" value={form.cooldown} onChange={(e) => set({ cooldown: e.target.value })} />
          </Label>
          <Label text="Tax slab % (intraday)" term="slab">
            <TextInput inputMode="decimal" aria-label="Tax slab" value={form.slab} onChange={(e) => set({ slab: e.target.value })} />
          </Label>
          <Label text="Max holding (bars)" term="maxHold">
            <TextInput inputMode="numeric" aria-label="Max holding" placeholder="No limit" value={form.maxHold} onChange={(e) => set({ maxHold: e.target.value })} />
          </Label>
          <div className="col-span-2 flex flex-wrap items-end gap-4 pb-2">
            <span className="flex items-center gap-1.5">
              <Check checked={form.trainTest} onChange={(trainTest) => set({ trainTest })}>
                Train / test split (70 / 30)
              </Check>
              <Info term="trainTest" label="Train / test split" />
            </span>
            <span className="flex items-center gap-1.5">
              <Check checked={form.compounding} onChange={(compounding) => set({ compounding })}>
                Compound
              </Check>
              <Info term="compounding" label="Compound" />
            </span>
          </div>
        </div>
      </Collapsible>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <button
          type="submit"
          disabled={busy}
          className="rounded-lg bg-emerald-600 px-6 py-2.5 font-medium on-accent hover:bg-emerald-500 disabled:opacity-60 sm:w-56"
        >
          {busy ? "Running…" : "▶ Run backtest"}
        </button>
        <a
          href={scanLink}
          target="_blank"
          rel="noopener"
          className="rounded-lg border border-zinc-700 px-4 py-2.5 text-center text-sm hover:bg-zinc-900"
        >
          Run all strategies on {form.symbol.trim().toUpperCase() || "this stock"} ↗
        </a>
        <a
          href={`/backtest/multi?strategy=${encodeURIComponent(form.strategyId)}&period=${form.period === "custom" ? "5Y" : form.period}&broker=${encodeURIComponent(form.broker)}&slippage=${encodeURIComponent(form.slippage)}`}
          target="_blank"
          rel="noopener"
          className="rounded-lg border border-zinc-700 px-4 py-2.5 text-center text-sm hover:bg-zinc-900"
        >
          Run this strategy on many stocks ↗
        </a>
        {error && (
          <p role="alert" className="text-sm text-red-400">
            {error}
          </p>
        )}
      </div>
    </form>
  );
}
