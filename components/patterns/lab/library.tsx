"use client";

/** Pattern Lab left column: every pattern with how often it formed and, under the chosen
 * approach, its profit per trade (after charges) and win rate here. */

import { useState } from "react";

import { PatternGlyph } from "@/components/patterns/pattern-glyph";
import type { PatternInfo, PatternSide, PatternStat } from "@/lib/patterns/types";
import { SIDE_COLOR, SIDE_LABEL } from "@/lib/patterns/view";

type SideFilter = "all" | PatternSide;
type Sort = "seen" | "profit";

export function Library({ patterns, stats, focus, tops, onFocus, loading }: { patterns: PatternInfo[]; stats: Map<string, PatternStat>; focus: string | null; tops?: Map<string, number>; onFocus: (id: string) => void; loading: boolean }) {
  const [side, setSide] = useState<SideFilter>("all");
  const [sort, setSort] = useState<Sort>("seen");
  const [q, setQ] = useState("");
  const list = patterns
    .filter((p) => side === "all" || p.side === side)
    .filter((p) => !q || p.name.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => {
      const key = (s?: PatternStat) => (sort === "seen" ? (s?.seen ?? -1) : s?.trades ? (s.avg_ret ?? -1e9) : -1e9);
      return key(stats.get(b.id)) - key(stats.get(a.id)) || a.name.localeCompare(b.name);
    });
  return (
    <aside className="rounded-3xl border border-zinc-800 bg-zinc-950/70 p-3 lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:overflow-hidden" aria-label="Pattern library">
      <div className="flex items-center justify-between px-1">
        <p className="text-sm font-semibold">Patterns</p>
        <span className="text-[11px] text-zinc-500">{loading ? "testing…" : `${patterns.length} patterns`}</span>
      </div>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a pattern" aria-label="Find a pattern" className="mt-2 w-full rounded-xl border border-zinc-800 bg-zinc-900/70 px-3 py-1.5 text-sm outline-none focus:border-emerald-500/60" />
      <div className="mt-2 flex gap-1 text-[11px]">
        {(["all", "bull", "bear", "neutral"] as SideFilter[]).map((s) => (
          <button key={s} type="button" aria-pressed={side === s} onClick={() => setSide(s)} className={`flex-1 rounded-lg px-2 py-1 font-medium ${side === s ? "bg-zinc-800 text-zinc-100" : "text-zinc-500 hover:text-zinc-300"}`}>
            {s === "all" ? "All" : SIDE_LABEL[s]}
          </button>
        ))}
      </div>
      <div className="mt-1 flex gap-1 text-[11px] text-zinc-500">
        <span className="px-1 py-1">Sort:</span>
        {(["seen", "profit"] as Sort[]).map((s) => (
          <button key={s} type="button" aria-pressed={sort === s} onClick={() => setSort(s)} className={`rounded-lg px-2 py-1 ${sort === s ? "text-amber-300" : "hover:text-zinc-300"}`}>
            {s === "seen" ? "Most seen" : "Profit per trade"}
          </button>
        ))}
      </div>
      <ul className="mt-2 max-h-[26rem] space-y-1 overflow-y-auto pr-1 lg:max-h-[calc(100vh-17rem)]">
        {list.map((p) => {
          const s = stats.get(p.id);
          const on = focus === p.id;
          return (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => onFocus(p.id)}
                aria-pressed={on}
                className={`flex w-full items-center gap-3 rounded-2xl border px-2.5 py-2 text-left transition ${on ? "border-amber-400/50 bg-amber-500/10" : "border-transparent hover:border-zinc-700 hover:bg-zinc-900/60"} ${s ? "" : "opacity-55"}`}
              >
                <span className="grid h-12 w-16 shrink-0 place-items-center rounded-xl bg-zinc-900/80 ring-1 ring-zinc-800">
                  <PatternGlyph shape={p.shape} size={40} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: SIDE_COLOR[p.side] }} />
                    <span className="truncate text-sm font-medium">{p.name}</span>
                    {tops?.get(p.id) && (
                      <span className="shrink-0 rounded-full bg-amber-400/15 px-1.5 text-[10px] font-semibold text-amber-300" title="One of this stock's top patterns">
                        ★{tops.get(p.id)}
                      </span>
                    )}
                  </span>
                  <span className="text-[11px] text-zinc-500">
                    {s ? (
                      <>
                        {s.seen}× seen
                        {s.trades ? (
                          <>
                            {" · "}
                            <span className={(s.avg_ret ?? 0) > 0 ? "text-emerald-400" : "text-rose-400"}>
                              {(s.avg_ret ?? 0) > 0 ? "+" : ""}
                              {s.avg_ret?.toFixed(1)}%/trade
                            </span>
                            {` · ${s.win_rate?.toFixed(0)}% win`}
                          </>
                        ) : null}
                      </>
                    ) : (
                      "not seen here"
                    )}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
