"use client";

/** The focused pattern's record on this stock. Phone: glyph and win-rate ring side by side,
 * the name and its meaning below at full width. */

import { motion } from "motion/react";

import { PatternGlyph } from "@/components/patterns/pattern-glyph";
import { pct, tone } from "@/lib/patterns/format";
import type { PatternInfo, PatternResult, PatternStat } from "@/lib/patterns/types";
import { ringDash, SIDE_COLOR, SIDE_LABEL, SKIP_SHORT } from "@/lib/patterns/view";

function Kpi({ label, value, cls = "", sub }: { label: string; value: string; cls?: string; sub?: string }) {
  return (
    <div className="rounded-2xl bg-zinc-900/60 p-3 ring-1 ring-zinc-800/80">
      <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-zinc-500">{label}</p>
      <p className={`mt-1 text-lg font-semibold tabular-nums ${cls}`}>{value}</p>
      {sub && <p className="text-[11px] text-zinc-500">{sub}</p>}
    </div>
  );
}

export function FocusCard({ p, s, r }: { p: PatternInfo; s: PatternStat | undefined; r: PatternResult }) {
  const win = s?.win_rate ?? 0;
  const good = (s?.avg_ret ?? 0) > 0;
  const exits = s ? [`${s.targets} target`, `${s.stops} SL`, s.trails ? `${s.trails} trailing` : "", s.time_exits ? `${s.time_exits} time` : ""].filter(Boolean).join(" · ") : "";
  const notTaken = s ? Object.entries(s.not_taken) : [];
  const skippedN = notTaken.reduce((a, [, n]) => a + (n ?? 0), 0);
  return (
    <motion.section initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="rounded-3xl border border-amber-400/25 bg-zinc-950/80 p-4 sm:p-5" aria-label={`${p.name} on ${r.symbol}`}>
      <div className="flex flex-wrap items-start gap-4 sm:gap-5">
        <div className="grid h-24 w-28 shrink-0 place-items-center rounded-2xl bg-zinc-900/80 ring-1 ring-zinc-800 sm:h-28 sm:w-36">
          <PatternGlyph shape={p.shape} size={84} label={`${p.name} structure`} />
        </div>
        <div className="order-3 w-full min-w-0 sm:order-2 sm:w-auto sm:flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-bold">{p.name}</h2>
            <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: `${SIDE_COLOR[p.side]}22`, color: SIDE_COLOR[p.side] }}>
              {SIDE_LABEL[p.side]}
            </span>
          </div>
          <p className="mt-1.5 max-w-2xl text-sm text-zinc-300">{p.about}</p>
        </div>
        {s && s.trades > 0 && (
          <div className="relative order-2 ml-auto grid h-24 w-24 shrink-0 place-items-center sm:order-3 sm:ml-0 sm:h-28 sm:w-28" aria-label={`Win rate ${win.toFixed(0)}%`}>
            <svg viewBox="0 0 100 100" className="absolute inset-0 -rotate-90">
              <circle cx="50" cy="50" r="42" fill="none" stroke="rgba(113,113,122,0.25)" strokeWidth="9" />
              <circle cx="50" cy="50" r="42" fill="none" stroke={good ? "#34d399" : "#fb7185"} strokeWidth="9" strokeLinecap="round" strokeDasharray={ringDash(win, 42)} />
            </svg>
            <div className="text-center">
              <p className="text-2xl font-bold tabular-nums">{win.toFixed(0)}%</p>
              <p className="text-[10px] uppercase tracking-wide text-zinc-500">win rate</p>
            </div>
          </div>
        )}
      </div>

      {p.side === "bear" && <p className="mt-4 rounded-xl bg-rose-500/10 px-3 py-2 text-xs text-rose-200">Bearish patterns are shown for information only and not traded: holding a short overnight is not possible in cash shares.</p>}
      {!s ? (
        <p className="mt-4 text-sm text-zinc-400">This pattern did not form on {r.symbol} in the last {r.years} years.</p>
      ) : (
        <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Kpi label="Formed" value={`${s.seen}×`} sub={`in ${r.years} years`} />
          <Kpi label="Next 10 days" value={`${s.up_after} up · ${s.down_after} down`} cls={s.up_after >= s.down_after ? "text-emerald-400" : "text-rose-400"} />
          <Kpi label="Total trades" value={`${s.trades}`} sub={`${s.wins} win · ${s.losses} loss${s.open ? ` · ${s.open} still open` : ""}`} />
          <Kpi label="Win rate" value={s.win_rate === null ? "—" : `${s.win_rate}%`} cls={good ? "text-emerald-400" : "text-rose-400"} sub={exits} />
          <Kpi label="Avg win" value={pct(s.avg_win)} cls="text-emerald-400" sub={`best ${pct(s.best)}`} />
          <Kpi label="Avg loss" value={pct(s.avg_loss)} cls="text-rose-400" sub={`worst ${pct(s.worst)}`} />
          <Kpi label="Profit per trade" value={pct(s.avg_ret)} cls={tone(s.avg_ret)} sub={`after charges${s.avg_bars ? ` · held ${s.avg_bars} days` : ""}`} />
          <Kpi label="Not taken" value={`${skippedN}`} sub={notTaken.length ? notTaken.map(([k, n]) => `${n} ${SKIP_SHORT[k] ?? k}`).join(" · ") : "every one traded"} />
        </div>
      )}
    </motion.section>
  );
}
