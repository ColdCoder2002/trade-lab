"use client";

/** The 4 ways to trade a pattern (A1 / A2 / B1 / B2) side by side, for the focused pattern or
 * all of them; picking one switches the chart, the cards and the table to its trades. */

import { motion } from "motion/react";

import { APPROACH_CODES, APPROACH_COLOR, APPROACH_INFO, FEW_TRADES, leader, type ApproachRecord } from "@/lib/patterns/approach";
import { pct } from "@/lib/patterns/format";
import type { ApproachCode, ApproachInfo } from "@/lib/patterns/types";

export function Approaches({ info, rec, value, onChange, scope }: { info?: ApproachInfo[]; rec: Record<ApproachCode, ApproachRecord> | null; value: ApproachCode; onChange: (c: ApproachCode) => void; scope: string }) {
  const about = new Map((info?.length ? info : APPROACH_INFO).map((a) => [a.code, a]));
  const best = rec ? leader(rec) : null;
  const picked = about.get(value);
  return (
    <section className="rounded-3xl border border-zinc-800 bg-zinc-950/70 p-4" aria-label="Ways to trade">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold">4 ways to trade {scope}</h2>
        <p className="text-xs text-zinc-500">Profit per trade after charges · pick one to see its trades</p>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 lg:grid-cols-4" role="group" aria-label="Approach">
        {APPROACH_CODES.map((code) => {
          const a = about.get(code);
          const r = rec?.[code];
          const on = code === value;
          const color = APPROACH_COLOR[code];
          return (
            <motion.button
              key={code}
              type="button"
              aria-pressed={on}
              title={a?.how}
              onClick={() => onChange(code)}
              whileHover={{ y: -2 }}
              className={`relative flex min-h-[7.5rem] flex-col gap-1 overflow-hidden rounded-2xl border bg-zinc-900/50 p-3 text-left transition-colors ${on ? "" : "border-zinc-800 hover:border-zinc-600"}`}
              style={on ? { borderColor: color, boxShadow: `inset 0 0 0 1px ${color}` } : { borderLeft: `3px solid ${color}` }}
              data-testid={`approach-${code}`}
            >
              <span className="flex flex-wrap items-center gap-1.5">
                <span className="grid h-7 w-8 place-items-center rounded-lg text-xs font-extrabold text-zinc-950" style={{ background: color }}>
                  {code}
                </span>
                <span className="text-xs font-semibold text-zinc-200">{a?.name}</span>
              </span>
              {r && r.trades > 0 ? (
                <>
                  <span className={`text-xl font-bold tabular-nums ${(r.avg ?? 0) > 0 ? "text-emerald-400" : "text-rose-400"}`}>
                    {pct(r.avg)}
                    <span className="ml-1 text-[11px] font-normal text-zinc-500">per trade</span>
                  </span>
                  <span className="text-[11px] text-zinc-400">
                    {r.winRate?.toFixed(0)}% won · {r.trades} trades{r.open ? ` · ${r.open} open` : ""}
                  </span>
                  <span className="text-[11px] text-zinc-500">
                    win {pct(r.avgWin)} · loss {pct(r.avgLoss)}
                  </span>
                </>
              ) : (
                <span className="mt-1 text-xs text-zinc-500">No closed trades</span>
              )}
              <span className="mt-auto flex flex-wrap gap-1 pt-1">
                {a?.alerts && <span className="rounded-full border border-cyan-700 bg-cyan-500/10 px-2 py-px text-[10px] text-cyan-200">Telegram alerts</span>}
                {best === code && <span className="rounded-full border border-emerald-800 bg-emerald-500/10 px-2 py-px text-[10px] text-emerald-300">Best here</span>}
                {r && r.trades > 0 && r.trades < FEW_TRADES && <span className="rounded-full border border-amber-800 bg-amber-500/10 px-2 py-px text-[10px] text-amber-300">Few trades</span>}
              </span>
            </motion.button>
          );
        })}
      </div>
      {picked && (
        <p className="mt-3 text-xs text-zinc-300">
          <span className="font-semibold" style={{ color: APPROACH_COLOR[value] }}>
            {value} · {picked.name}:
          </span>{" "}
          {picked.how}
        </p>
      )}
    </section>
  );
}
