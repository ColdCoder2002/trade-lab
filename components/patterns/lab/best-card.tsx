"use client";

/** Shown when no pattern is focused: the patterns with the best profit per trade on this stock
 * (after charges, under the chosen approach). */

import { motion } from "motion/react";

import { PatternGlyph } from "@/components/patterns/pattern-glyph";
import type { PatternInfo, PatternResult } from "@/lib/patterns/types";
import { ranked } from "@/lib/patterns/view";

export function BestCard({ r, info, onFocus }: { r: PatternResult; info: Map<string, PatternInfo>; onFocus: (id: string) => void }) {
  const best = ranked(r.stats).slice(0, 8);
  const seen = r.stats.reduce((a, s) => a + s.seen, 0);
  return (
    <motion.section initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="rounded-3xl border border-zinc-800 bg-zinc-950/70 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">What worked on {r.symbol}</h2>
        <p className="text-xs text-zinc-500">
          {seen} patterns in {r.years}Y · best profit per trade first (3+ closed trades, after charges)
        </p>
      </div>
      {best.length ? (
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">
          {best.map((s, i) => {
            const p = info.get(s.pattern);
            return (
              <li key={s.pattern}>
                <button type="button" onClick={() => onFocus(s.pattern)} className="flex w-full items-center gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-2.5 text-left hover:border-amber-400/40">
                  <span className="w-5 text-center text-xs text-zinc-500">{i + 1}</span>
                  {p && <PatternGlyph shape={p.shape} size={34} />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{s.name}</span>
                    <span className="text-[11px] text-zinc-500">
                      {s.trades} trades · {s.wins} win / {s.losses} loss
                    </span>
                  </span>
                  <span className="text-right">
                    <span className={`block text-sm font-semibold tabular-nums ${(s.avg_ret ?? 0) > 0 ? "text-emerald-400" : "text-rose-400"}`}>
                      {(s.avg_ret ?? 0) > 0 ? "+" : ""}
                      {s.avg_ret?.toFixed(1)}%
                    </span>
                    <span className="block text-[10px] text-zinc-500">{s.win_rate?.toFixed(0)}% won</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-zinc-400">Too few closed trades here to rank; try a longer history.</p>
      )}
    </motion.section>
  );
}
