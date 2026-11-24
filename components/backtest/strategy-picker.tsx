"use client";

import { useMemo, useState } from "react";

import { CATEGORY_LABEL, filterStrategies } from "@/lib/backtest/form";
import type { Category, Strategy } from "@/lib/backtest/types";

const CATEGORIES = Object.keys(CATEGORY_LABEL) as Category[];

export function StrategyPicker({
  strategies,
  selected,
  onPick,
}: {
  strategies: Strategy[];
  selected: string;
  onPick: (s: Strategy) => void;
}) {
  const [text, setText] = useState("");
  const [category, setCategory] = useState<Category | "all">("all");
  const shown = useMemo(() => filterStrategies(strategies, text, category), [strategies, text, category]);
  const current = strategies.find((s) => s.id === selected);

  return (
    <div className="space-y-2">
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={`Search ${strategies.length} strategies`}
        aria-label="Search strategies"
        className="w-full rounded-lg border border-zinc-800 bg-zinc-900/60 px-2.5 py-1.5 text-sm outline-none focus:border-emerald-500"
      />
      <div className="flex flex-wrap gap-1">
        {(["all", ...CATEGORIES] as const).map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setCategory(c)}
            className={`rounded-full px-2 py-0.5 text-[11px] ${
              category === c ? "bg-emerald-600 on-accent" : "bg-zinc-900 text-zinc-400 hover:bg-zinc-800"
            }`}
          >
            {c === "all" ? "All" : CATEGORY_LABEL[c]}
          </button>
        ))}
      </div>
      <ul role="listbox" aria-label="Strategies" className="max-h-56 space-y-0.5 overflow-y-auto rounded-lg border border-zinc-800 p-1">
        {shown.map((s) => (
          <li key={s.id}>
            <button
              type="button"
              role="option"
              aria-selected={s.id === selected}
              onClick={() => onPick(s)}
              className={`flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm ${
                s.id === selected ? "bg-emerald-600/15 text-emerald-300" : "hover:bg-zinc-900"
              }`}
            >
              <span className="truncate">{s.name}</span>
              <span className="shrink-0 text-[10px] text-zinc-500">
                {s.side === "short" ? "Short · " : ""}
                {s.timeframes.join(" ")}
              </span>
            </button>
          </li>
        ))}
        {shown.length === 0 && <li className="px-2 py-3 text-center text-xs text-zinc-500">No strategy matches.</li>}
      </ul>
      {current && <p className="text-xs text-zinc-500">{current.description}</p>}
    </div>
  );
}
