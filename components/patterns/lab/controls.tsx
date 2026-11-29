"use client";

/** Pattern Lab inputs: a segmented picker and the stock search box. */

import { useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import { useState } from "react";

import { endpoints } from "@/lib/api";

export function Seg<T extends string | number>({ label, value, options, onChange, fmt }: { label: string; value: T; options: T[]; onChange: (v: T) => void; fmt?: (v: T) => string }) {
  return (
    <div className="min-w-0">
      <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">{label}</p>
      <div role="group" aria-label={label} className="flex gap-1 rounded-xl bg-zinc-950/60 p-1 ring-1 ring-zinc-800">
        {options.map((o) => (
          <button
            key={String(o)}
            type="button"
            aria-pressed={value === o}
            onClick={() => onChange(o)}
            className={`relative flex-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${value === o ? "on-accent" : "text-zinc-400 hover:text-zinc-100"}`}
          >
            {value === o && <motion.span layoutId={`seg-${label}`} className="absolute inset-0 rounded-lg bg-emerald-600" />}
            <span className="relative whitespace-nowrap">{fmt ? fmt(o) : String(o)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function SymbolPicker({ value, onPick }: { value: string; onPick: (s: string) => void }) {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: ["search", text], queryFn: () => endpoints.search(text), enabled: text.length >= 1, staleTime: 60_000 });
  const items = (q.data ?? []).filter((i) => i.kind === "EQ").slice(0, 8);
  const pick = (s: string) => {
    onPick(s);
    setText("");
    setOpen(false);
  };
  return (
    <div className="relative w-full sm:w-72">
      <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">Stock</p>
      <input
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && items[0]) pick(items[0].symbol);
        }}
        placeholder={`${value} · type another stock`}
        aria-label="Stock"
        className="w-full rounded-xl border border-zinc-700 bg-zinc-950/70 px-4 py-2 text-sm outline-none placeholder:text-zinc-400 focus:border-emerald-500"
      />
      {open && items.length > 0 && (
        <ul role="listbox" className="absolute z-20 mt-1 w-full overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950 py-1 shadow-2xl">
          {items.map((i) => (
            <li key={i.symbol}>
              <button type="button" role="option" aria-selected={false} onClick={() => pick(i.symbol)} className="flex w-full items-baseline gap-2 px-3 py-2 text-left text-sm hover:bg-zinc-800">
                <span className="font-semibold">{i.symbol}</span>
                <span className="truncate text-xs text-zinc-500">{i.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
