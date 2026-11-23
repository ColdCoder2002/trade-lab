"use client";

import { motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";

import { searchStudies, type StudyDef } from "@/lib/indicators/studies";

function Highlight({ text, hits }: { text: string; hits: number[] }) {
  const set = new Set(hits);
  return (
    <>
      {[...text].map((ch, i) => (
        <span key={i} className={set.has(i) ? "text-emerald-400" : undefined}>
          {ch}
        </span>
      ))}
    </>
  );
}

/** TradingView-style "Indicators" picker: search, list, click to add (stays open). */
export function IndicatorsDialog({
  onAdd,
  onClose,
  counts,
}: {
  onAdd: (def: StudyDef) => void;
  onClose: () => void;
  counts: Record<string, number>;
}) {
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const [flash, setFlash] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const results = useMemo(() => searchStudies(q), [q]);

  useEffect(() => input.current?.focus(), []);
  useEffect(() => {
    list.current?.querySelector(`[data-idx="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  function add(def: StudyDef) {
    onAdd(def);
    setFlash(def.id);
    setTimeout(() => setFlash((f) => (f === def.id ? null : f)), 900);
  }

  function onKey(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter" && results[active]) {
      add(results[active].def);
    } else if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
    }
  }

  return (
    <div className="absolute inset-0 z-[90] flex items-start justify-center bg-black/30 p-4 pt-16" onMouseDown={onClose}>
      <motion.div
        role="dialog"
        aria-label="Indicators"
        initial={{ opacity: 0, y: -8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.15 }}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={onKey}
        className="flex max-h-[min(640px,80vh)] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
          <h2 className="text-lg font-semibold">Indicators</h2>
          <button onClick={onClose} aria-label="Close indicators" className="grid h-8 w-8 place-items-center rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-white">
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
              setQ(e.target.value);
              setActive(0);
            }}
            placeholder="Search"
            aria-label="Search indicators"
            className="w-full bg-transparent text-base outline-none placeholder:text-zinc-500"
          />
        </label>
        <p className="px-5 pb-1 pt-3 text-[11px] font-medium uppercase tracking-wider text-zinc-500">Script name</p>
        <ul ref={list} className="min-h-0 flex-1 overflow-y-auto pb-2" role="listbox" aria-label="Indicator list">
          {results.map(({ def, hits }, i) => (
            <li key={def.id} data-idx={i}>
              <button
                role="option"
                aria-selected={i === active}
                onMouseEnter={() => setActive(i)}
                onClick={() => add(def)}
                className={`flex w-full items-center justify-between gap-3 px-5 py-2 text-left text-[15px] ${i === active ? "bg-zinc-900" : ""}`}
              >
                <span>
                  <Highlight text={def.name} hits={hits} />
                </span>
                <span className="flex shrink-0 items-center gap-2 text-xs text-zinc-500">
                  {def.intradayOnly && <span>intraday</span>}
                  {flash === def.id ? (
                    <span className="text-emerald-400">✓ Added</span>
                  ) : counts[def.id] ? (
                    <span className="rounded bg-zinc-800 px-1.5 py-0.5 tabular-nums">{counts[def.id]}</span>
                  ) : null}
                </span>
              </button>
            </li>
          ))}
          {!results.length && <li className="px-5 py-6 text-sm text-zinc-500">No indicator matches “{q}”.</li>}
        </ul>
      </motion.div>
    </div>
  );
}
