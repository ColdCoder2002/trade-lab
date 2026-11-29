"use client";

/** This stock's top patterns from the weekly job: the bullish patterns that made money here over
 * the whole history under the alert rule (B1), and why the others do not count. */

import { motion } from "motion/react";

import { PatternGlyph } from "@/components/patterns/pattern-glyph";
import { pct } from "@/lib/patterns/format";
import type { EdgeFail, EdgeRow, PatternInfo, StockEdges } from "@/lib/patterns/types";

export const FAIL_TEXT: Record<EdgeFail, string> = {
  few_trades: "too few trades",
  losing: "lost money",
  low_pf: "wins too small for its losses",
  not_better_than_random: "no better than buying on any day",
  recent_weak: "did not work in the last 5 years",
};

const yearOf = (d: string | null) => (d ? d.slice(0, 4) : "");
const when = (d: string) => new Date(`${d}T00:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

function Row({ e, p, on, onFocus }: { e: EdgeRow; p?: PatternInfo; on: boolean; onFocus: (id: string) => void }) {
  return (
    <li>
      <button type="button" onClick={() => onFocus(e.pattern)} aria-pressed={on} className={`flex w-full items-center gap-3 rounded-2xl border p-2.5 text-left transition hover:border-amber-400/50 ${on ? "border-amber-400/60 bg-amber-500/10" : "border-zinc-800 bg-zinc-900/50"}`}>
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-amber-400/15 text-sm font-bold text-amber-300">★{e.rank}</span>
        {p && <PatternGlyph shape={p.shape} size={34} />}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{e.name}</span>
          <span className="block text-[11px] text-zinc-400">
            {e.trades} trades · {e.win_rate.toFixed(0)}% won · win {pct(e.avg_win)} / loss {pct(e.avg_loss)}
          </span>
          <span className="block text-[11px] text-zinc-500">
            Last 5 years: {e.recent_trades} trades, {pct(e.recent_avg)} each · beats a random buy by {pct(e.beats)}
          </span>
        </span>
        <span className="text-right">
          <span className="block text-base font-bold tabular-nums text-emerald-400">{pct(e.avg)}</span>
          <span className="block text-[10px] text-zinc-500">per trade</span>
        </span>
      </button>
    </li>
  );
}

export function TopCard({ data, symbol, info, focus, onFocus }: { data: StockEdges | undefined; symbol: string; info: Map<string, PatternInfo>; focus: string | null; onFocus: (id: string) => void }) {
  const top = (data?.rows ?? []).filter((e) => e.rank !== null);
  const near = (data?.rows ?? []).filter((e) => e.rank === null && e.avg > 0).slice(0, 3);
  return (
    <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="rounded-3xl border border-amber-400/25 bg-gradient-to-br from-amber-500/[0.07] to-transparent p-4" aria-label={`Top patterns for ${symbol}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold">★ Top patterns for {symbol}</h2>
        {data?.updated && (
          <p className="text-[11px] text-zinc-500">
            Whole history since {yearOf(data.since)} · rule B1 · after charges · updated {when(data.updated)}
          </p>
        )}
      </div>
      {!data ? (
        <p className="mt-2 text-sm text-zinc-500">Loading…</p>
      ) : !data.updated ? (
        <p className="mt-2 text-sm text-zinc-400">Not worked out for {symbol} yet. The weekly job (Sunday morning) checks every Nifty 500 stock.</p>
      ) : top.length ? (
        <ul className="mt-3 grid gap-2 lg:grid-cols-2">
          {top.map((e) => (
            <Row key={e.pattern} e={e} p={info.get(e.pattern)} on={focus === e.pattern} onFocus={onFocus} />
          ))}
        </ul>
      ) : (
        <div className="mt-2 text-sm text-zinc-400">
          <p>No pattern passed every check on {symbol}. That is a real answer: no alerts come for this stock.</p>
          {near.length > 0 && (
            <ul className="mt-2 space-y-1 text-xs">
              {near.map((e) => (
                <li key={e.pattern}>
                  <button type="button" onClick={() => onFocus(e.pattern)} className="text-left hover:text-zinc-200">
                    <span className="font-medium text-zinc-200">{e.name}</span> {pct(e.avg)} per trade over {e.trades} trades, but {e.fails.map((f) => FAIL_TEXT[f]).join(", ")}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {data?.updated && (
        <details className="mt-3 text-xs text-zinc-400">
          <summary className="cursor-pointer text-sky-300">How is a top pattern picked?</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>Traded with B1 on all of {symbol}&apos;s history: buy when the price crosses the pattern&apos;s high, SL under its low, target 2R or the last swing high, after charges.</li>
            <li>At least {data.min_trades} closed trades, so it is not luck.</li>
            <li>Makes money per trade, and its wins add up to at least {data.min_profit_factor}× its losses.</li>
            <li>
              Beats the same rule started on any day: on {symbol} that makes {pct(data.baseline)} per trade over {data.baseline_trades} trades.
            </li>
            <li>Also made money in the last 5 years (at least {data.min_recent} trades there).</li>
            <li>The best 5 by profit per trade and number of trades. Telegram alerts come only for these.</li>
          </ul>
        </details>
      )}
    </motion.section>
  );
}
