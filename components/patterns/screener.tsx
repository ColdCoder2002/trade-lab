"use client";

/** Today's candlestick patterns across stocks (from the nightly scan). Picking one loads that
 * stock and pattern into the lab. */

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { endpoints } from "@/lib/api";
import type { PatternSide } from "@/lib/patterns/types";
import { SIDE_COLOR, SIDE_LABEL } from "@/lib/patterns/view";

type Filter = "all" | PatternSide;

export function Screener({ onPick }: { onPick: (symbol: string, pattern: string) => void }) {
  const [open, setOpen] = useState(false);
  const [side, setSide] = useState<Filter>("bull");
  const [state, setState] = useState<"all" | "triggered">("all");
  const q = useQuery({ queryKey: ["pattern-screener"], queryFn: endpoints.patternScreener, staleTime: 10 * 60_000 });
  const rows = (q.data?.rows ?? []).filter((r) => (side === "all" || r.side === side) && (state === "all" || r.state === "triggered"));
  const total = q.data?.rows.length ?? 0;
  return (
    <section className="mt-4 overflow-hidden rounded-3xl border border-amber-400/20 bg-zinc-950/70" aria-label="Today's patterns">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-amber-500/5">
        <span>
          <span className="text-sm font-semibold">Today&apos;s patterns across stocks</span>
          <span className="ml-2 text-xs text-zinc-500">{q.data?.day ? `${total} found on ${q.data.day} · nightly scan of the Nifty 500 and saved stocks` : "the nightly scan has not run yet"}</span>
        </span>
        <span className={`text-zinc-400 transition-transform ${open ? "rotate-180" : ""}`}>▾</span>
      </button>
      {open && (
        <div className="border-t border-zinc-800/80 px-4 pb-4 pt-3">
          <div className="flex flex-wrap gap-1.5 text-xs">
            {(["bull", "bear", "neutral", "all"] as Filter[]).map((s) => (
              <button key={s} type="button" aria-pressed={side === s} onClick={() => setSide(s)} className={`rounded-full px-3 py-1 ${side === s ? "bg-amber-500/15 text-amber-300" : "text-zinc-400 hover:text-zinc-200"}`}>
                {s === "all" ? "All" : SIDE_LABEL[s]}
              </button>
            ))}
            <span className="mx-1 w-px bg-zinc-800" />
            {(["all", "triggered"] as const).map((s) => (
              <button key={s} type="button" aria-pressed={state === s} onClick={() => setState(s)} className={`rounded-full px-3 py-1 ${state === s ? "bg-violet-500/15 text-violet-300" : "text-zinc-400 hover:text-zinc-200"}`}>
                {s === "all" ? "Formed or triggered" : "Triggered only"}
              </button>
            ))}
          </div>
          {rows.length ? (
            <ul className="mt-3 grid max-h-72 gap-1.5 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
              {rows.map((r) => (
                <li key={r.symbol + r.pattern}>
                  <button type="button" onClick={() => onPick(r.symbol, r.pattern)} className="flex w-full items-center gap-2 rounded-xl border border-zinc-800 px-3 py-2 text-left text-sm hover:border-amber-400/40">
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: SIDE_COLOR[r.side] }} />
                    <span className="min-w-0 flex-1">
                      <span className="font-semibold">{r.symbol}</span> <span className="text-zinc-400">{r.pattern_name}</span>
                      <span className="block truncate text-[11px] text-zinc-500">{r.industry || r.name}</span>
                    </span>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] ${r.state === "triggered" ? "bg-emerald-500/15 text-emerald-300" : "bg-zinc-800 text-zinc-400"}`}>{r.state}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-zinc-500">{q.isLoading ? "Loading…" : "Nothing matches."}</p>
          )}
        </div>
      )}
    </section>
  );
}
