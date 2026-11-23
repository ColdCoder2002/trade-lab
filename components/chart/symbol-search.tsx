"use client";

import { useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import { useEffect, useRef, useState } from "react";

import { endpoints } from "@/lib/api";

/** TradingView-style symbol search: type, pick with arrows / Enter or click. */
export function SymbolSearch({ initial = "", onPick, onClose }: { initial?: string; onPick: (symbol: string) => void; onClose: () => void }) {
  const [q, setQ] = useState(initial);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const text = q.trim();
  const res = useQuery({ queryKey: ["search", text], queryFn: () => endpoints.search(text), enabled: text.length > 0, staleTime: 60_000 });
  const items = (text ? (res.data ?? []) : []).slice(0, 50);

  useEffect(() => {
    const el = input.current;
    el?.focus();
    el?.setSelectionRange(el.value.length, el.value.length);
  }, []);

  function pick(symbol: string) {
    onPick(symbol);
    onClose();
  }

  function onKey(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, items.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter" && items[active]) {
      pick(items[active].symbol);
    } else if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
    }
  }

  return (
    <div className="fixed inset-0 z-[95] flex items-start justify-center bg-black/30 p-4 pt-16" onMouseDown={onClose}>
      <motion.div
        role="dialog"
        aria-label="Symbol search"
        initial={{ opacity: 0, y: -8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.15 }}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={onKey}
        className="flex max-h-[min(640px,80vh)] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
          <h2 className="text-lg font-semibold">Symbol Search</h2>
          <button onClick={onClose} aria-label="Close symbol search" className="grid h-8 w-8 place-items-center rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-white">
            ✕
          </button>
        </div>
        <label className="flex items-center gap-3 border-b border-zinc-800 px-5 py-3">
          <svg viewBox="0 0 24 24" className="h-5 w-5 text-zinc-500" fill="none" stroke="currentColor" strokeWidth="1.8">
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-3.5-3.5" />
          </svg>
          <input
            ref={input}
            value={q}
            onChange={(e) => {
              setQ(e.target.value.toUpperCase());
              setActive(0);
            }}
            placeholder="Stock or index, e.g. TCS, NIFTY 50"
            aria-label="Symbol"
            className="w-full bg-transparent text-base uppercase outline-none placeholder:normal-case placeholder:text-zinc-500"
          />
        </label>
        <ul className="min-h-0 flex-1 overflow-y-auto py-1" role="listbox" aria-label="Symbols">
          {items.map((s, i) => (
            <li key={s.symbol}>
              <button
                role="option"
                aria-selected={i === active}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(s.symbol)}
                className={`flex w-full items-center gap-3 px-5 py-2 text-left ${i === active ? "bg-zinc-900" : ""}`}
              >
                <span className="w-32 shrink-0 truncate text-sm font-semibold">{s.symbol}</span>
                <span className="min-w-0 flex-1 truncate text-sm text-zinc-400">{s.name}</span>
                <span className="shrink-0 text-xs text-zinc-500">{s.kind === "INDEX" ? "index" : "stock"}</span>
                <span className="shrink-0 rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-medium text-zinc-300">NSE</span>
              </button>
            </li>
          ))}
          {text && res.isSuccess && !items.length && <li className="px-5 py-6 text-sm text-zinc-500">No symbol matches “{text}”.</li>}
          {!text && <li className="px-5 py-6 text-sm text-zinc-500">Type a stock or index name.</li>}
        </ul>
      </motion.div>
    </div>
  );
}
