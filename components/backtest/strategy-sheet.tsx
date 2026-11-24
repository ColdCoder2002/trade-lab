"use client";

import { useMemo, useState } from "react";

import { CATEGORY_LABEL, filterStrategies } from "@/lib/backtest/form";
import { describeRule, type Labels } from "@/lib/backtest/rules";
import type { Category, Stop, Strategy, Trailing } from "@/lib/backtest/types";
import { Sheet } from "@/components/backtest/sheet";

const CATEGORIES = (Object.keys(CATEGORY_LABEL) as Category[]).filter((c) => c !== "custom");

function stopText(s: Stop | null): string | null {
  if (!s) return null;
  return s.kind === "pct" ? `${s.value}%` : s.kind === "points" ? `₹${s.value}` : `${s.value} × ATR(${s.atr_period ?? 14})`;
}

function trailText(t: Trailing | null): string | null {
  if (!t) return null;
  if (t.kind === "pct") return `${t.value}%`;
  if (t.kind === "points") return `₹${t.value}`;
  if (t.kind === "atr") return `${t.value} × ATR(${t.atr_period})`;
  if (t.kind === "step") return `every +${t.value}% lift ${t.lift}%`;
  if (t.kind === "indicator_exit") return `close below ${t.ma.toUpperCase()} ${t.period}`;
  return t.level === "supertrend" ? `Supertrend(${t.period}, ${t.mult})` : "Parabolic SAR";
}

/** How a strategy works: the hand-written explanation plus its exact rules. */
export function StrategyDetails({ s, labels }: { s: Strategy; labels: Labels }) {
  const risk = [
    ["Stop-loss", stopText(s.stop_loss)],
    ["Target", stopText(s.target)],
    ["Trailing", trailText(s.trailing)],
  ].filter(([, v]) => v);
  return (
    <div className="mt-2 space-y-2 rounded-lg bg-zinc-900/60 p-3 text-xs leading-relaxed text-zinc-300">
      {(s.details || s.description)
        .split("\n")
        .filter(Boolean)
        .map((line) => {
          const [head, ...rest] = line.split(": ");
          return rest.length && head.length < 12 ? (
            <p key={line}>
              <span className="font-semibold text-zinc-100">{head}:</span> {rest.join(": ")}
            </p>
          ) : (
            <p key={line}>{line}</p>
          );
        })}
      <div className="border-t border-zinc-800 pt-2 font-mono text-[11px] text-zinc-400">
        <p>
          <span className="text-emerald-400">{s.side === "short" ? "SHORT" : "BUY"} when</span> {describeRule(s.entry, labels)}
        </p>
        <p>
          <span className="text-red-400">{s.side === "short" ? "COVER" : "SELL"} when</span> {describeRule(s.exit, labels)}
        </p>
        {risk.length > 0 && <p>Defaults: {risk.map(([k, v]) => `${k} ${v}`).join(" · ")}</p>}
      </div>
    </div>
  );
}

export function StrategySheet({
  strategies,
  selected,
  labels,
  onPick,
  onCustomize,
  onClose,
}: {
  strategies: Strategy[];
  selected: string;
  labels: Labels;
  onPick: (s: Strategy) => void;
  onCustomize: (s: Strategy) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const [category, setCategory] = useState<Category | "all">("all");
  const [open, setOpen] = useState<string | null>(null);
  const shown = useMemo(() => filterStrategies(strategies, text, category), [strategies, text, category]);

  return (
    <Sheet title={`Default strategies (${strategies.length})`} onClose={onClose}>
      <div className="sticky -top-4 z-10 -mx-4 -mt-4 space-y-2 border-b border-zinc-800 bg-zinc-950 px-4 py-3">
        <input
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Search by name or idea (e.g. RSI, breakout, VWAP)"
          aria-label="Search strategies"
          className="w-full rounded-lg border border-zinc-800 bg-zinc-900/60 px-3 py-2 text-sm outline-none focus:border-emerald-500"
        />
        <div className="flex flex-wrap gap-1">
          {(["all", ...CATEGORIES] as const).map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCategory(c)}
              className={`rounded-full px-2.5 py-0.5 text-xs ${category === c ? "bg-emerald-600 on-accent" : "bg-zinc-900 text-zinc-400 hover:bg-zinc-800"}`}
            >
              {c === "all" ? "All" : CATEGORY_LABEL[c]}
            </button>
          ))}
        </div>
      </div>
      <ul className="mt-3 space-y-2" aria-label="Strategies">
        {shown.map((s) => (
          <li key={s.id} className={`rounded-xl border p-3 ${s.id === selected ? "border-emerald-600/60 bg-emerald-600/5" : "border-zinc-800"}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-medium">{s.name}</p>
                <p className="text-[11px] text-zinc-500">
                  {CATEGORY_LABEL[s.category]} · {s.side === "short" ? "Short · " : ""}
                  {s.timeframes.join(" ")}
                </p>
                <p className="mt-1 text-xs text-zinc-400">{s.description}</p>
              </div>
              <button
                type="button"
                onClick={() => onPick(s)}
                className="shrink-0 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium on-accent hover:bg-emerald-500"
              >
                {s.id === selected ? "Selected" : "Select"}
              </button>
            </div>
            <div className="mt-2 flex gap-3 text-xs">
              <button type="button" onClick={() => setOpen(open === s.id ? null : s.id)} className="text-sky-400 hover:underline" aria-expanded={open === s.id}>
                {open === s.id ? "Hide how it works" : "Show how it works"}
              </button>
              <button type="button" onClick={() => onCustomize(s)} className="text-zinc-400 hover:text-zinc-200 hover:underline">
                Customize a copy
              </button>
            </div>
            {open === s.id && <StrategyDetails s={s} labels={labels} />}
          </li>
        ))}
        {shown.length === 0 && <li className="py-6 text-center text-sm text-zinc-500">No strategy matches.</li>}
      </ul>
    </Sheet>
  );
}
