"use client";

/** The 6-month test of the 4 approaches: a timeline, one lane per approach (profit per trade,
 * closed trades out of 40, win %, booked), who is ahead, and how the winner is picked. */

import { motion } from "motion/react";

import { CodeBadge, inr, pc, shortDay } from "@/components/journal/candles/parts";
import { aheadNow, decided, TEST_DAYS, TEST_TRADES, type Summary } from "@/lib/journal/patterns";
import { APPROACH_COLOR } from "@/lib/patterns/approach";
import type { ApproachCode, ApproachInfo } from "@/lib/patterns/types";

export function TestProgress({ sums, approaches, day, started, endsOn, value, onPick }: { sums: Record<ApproachCode, Summary>; approaches: ApproachInfo[]; day: number; started: string | null; endsOn: string | null; value: ApproachCode; onPick: (c: ApproachCode) => void }) {
  const lead = aheadNow(sums);
  const maxP = Math.max(0.1, ...Object.values(sums).map((s) => s.perTrade ?? 0));
  const order = [...approaches].sort((a, b) => (sums[b.code].perTrade ?? -99) - (sums[a.code].perTrade ?? -99));
  const second = order.find((a) => a.code !== lead && sums[a.code].perTrade !== null);
  const slow = Math.min(...Object.values(sums).map((s) => s.closedN));
  const final = decided(sums, day);
  const at = (day / TEST_DAYS) * 100;
  return (
    <section aria-labelledby="test-progress" className="rounded-3xl border border-zinc-800 bg-zinc-900 p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="test-progress" className="text-[17px] font-semibold">
          Test progress
        </h2>
        <span className={`rounded-full border px-2.5 py-0.5 text-xs ${final ? "border-emerald-700 bg-emerald-500/10 text-emerald-300" : "border-amber-800 bg-amber-400/10 text-amber-300"}`}>{final ? "Result ready" : "Too early to pick a winner"}</span>
      </div>

      <div className="relative mx-2 mb-8 mt-9" aria-label={`Day ${day} of ${TEST_DAYS}`}>
        <div className="h-2 overflow-hidden rounded bg-zinc-800">
          <motion.div className="h-full rounded bg-gradient-to-r from-amber-500 via-pink-500 to-violet-500" initial={{ width: 0 }} animate={{ width: `${at}%` }} transition={{ duration: 1.2 }} />
        </div>
        {(
          [
            [0, started ? `${shortDay(started)} · start` : "start"],
            [16.7, "1 month"],
            [50, "3 months"],
            [100, endsOn ? `${shortDay(endsOn)} · result` : "result"],
          ] as const
        ).map(([x, label], i) => (
          <span key={label} className="absolute -top-[3px] h-3.5 w-0.5 bg-zinc-600" style={{ left: `${x}%` }}>
            <span className={`absolute top-[18px] whitespace-nowrap text-[11px] text-zinc-400 ${i === 0 ? "left-0" : i === 3 ? "right-0" : "left-1/2 -translate-x-1/2"} ${i === 1 ? "hidden sm:block" : ""}`}>{label}</span>
          </span>
        ))}
        <motion.span className="absolute -top-[7px] h-[18px] w-[18px] -translate-x-1/2 rounded-full border-4 border-pink-500 bg-white shadow-[0_0_12px_#ec4899]" initial={{ left: "0%" }} animate={{ left: `${at}%` }} transition={{ duration: 1.2 }}>
          <span className="absolute -left-1.5 bottom-5 whitespace-nowrap text-xs font-bold text-pink-300">Day {day}</span>
        </motion.span>
      </div>

      <div className="mb-1.5 flex flex-wrap justify-between gap-2 text-[13px] text-zinc-500">
        <span>Profit per trade, after charges · tap one to see its numbers</span>
        <span>each needs {TEST_TRADES} closed trades</span>
      </div>
      <div className="space-y-2">
        {approaches.map((a) => {
          const s = sums[a.code];
          const c = APPROACH_COLOR[a.code];
          const on = a.code === value;
          return (
            <motion.button
              key={a.code}
              type="button"
              aria-pressed={on}
              onClick={() => onPick(a.code)}
              whileHover={{ x: 3 }}
              className="grid w-full items-center gap-x-4 gap-y-2 rounded-2xl border border-l-4 bg-zinc-950/70 px-3.5 py-3 text-left sm:grid-cols-[210px_minmax(0,1fr)]"
              style={{ borderColor: on ? c : "#27272a", borderLeftColor: c, boxShadow: on ? `inset 0 0 0 1px ${c}` : undefined }}
            >
              <span className="flex flex-wrap items-center gap-2.5">
                <CodeBadge code={a.code} size={32} />
                <b>{a.name}</b>
                {a.alerts && <span className="rounded-full border border-cyan-700 bg-cyan-500/10 px-2 py-px text-[11px] text-cyan-200">Telegram</span>}
                {lead === a.code && <span className="rounded-full border border-emerald-800 bg-emerald-500/10 px-2 py-px text-[11px] text-emerald-300">ahead now</span>}
              </span>
              <span className="grid grid-cols-[minmax(0,1fr)_56px] items-center gap-2.5">
                <span className="h-3 overflow-hidden rounded-md bg-zinc-800">
                  <motion.span className="block h-full rounded-md" style={{ background: c }} initial={{ width: 0 }} animate={{ width: `${(Math.max(0, s.perTrade ?? 0) / (maxP * 1.15)) * 100}%` }} transition={{ duration: 0.9 }} />
                </span>
                <b className={`text-right ${(s.perTrade ?? 0) >= 0 ? "text-emerald-400" : "text-rose-400"}`}>{pc(s.perTrade)}</b>
              </span>
              <span className="col-span-full flex flex-wrap items-center gap-3 text-xs text-zinc-400">
                <span className="flex max-w-60 flex-wrap gap-0.5" aria-hidden="true">
                  {Array.from({ length: TEST_TRADES }, (_, i) => (
                    <i key={i} className="h-2.5 w-1 rounded-[1px]" style={{ background: i < s.closedN ? c : "#3f3f46" }} />
                  ))}
                </span>
                <span>
                  {Math.min(s.closedN, 999)} / {TEST_TRADES} closed
                </span>
                <span>{s.winRate === null ? "—" : `${s.winRate}% won`}</span>
                <span>
                  Booked <b className="text-zinc-100">{inr(s.booked)}</b>
                </span>
              </span>
            </motion.button>
          );
        })}
      </div>

      <div className="mt-3.5 flex items-start gap-2.5 rounded-xl border border-amber-400/30 bg-amber-400/[0.07] px-3.5 py-2.5 text-[13px]">
        <span className="text-amber-300" aria-hidden="true">
          ●
        </span>
        <span>
          {lead && second ? (
            <>
              <b style={{ color: APPROACH_COLOR[lead] }}>{lead}</b> is ahead by {((sums[lead].perTrade ?? 0) - (sums[second.code].perTrade ?? 0)).toFixed(1)}% per trade over {second.code}.{" "}
            </>
          ) : lead ? (
            <>
              <b style={{ color: APPROACH_COLOR[lead] }}>{lead}</b> is the only one with closed trades so far.{" "}
            </>
          ) : (
            "No closed trades yet. "
          )}
          {final ? "The test is complete." : `Not final: needs day ${TEST_DAYS} and ${TEST_TRADES} closed trades each (slowest has ${slow}).`}
        </span>
      </div>

      <details className="group mt-4 border-t border-zinc-800 pt-2.5">
        <summary className="flex min-h-8 cursor-pointer list-none items-center gap-1.5 text-[13px] text-sky-300 [&::-webkit-details-marker]:hidden">
          How is the winner picked? <span className="text-[11px] transition-transform group-open:rotate-180">▾</span>
        </summary>
        <dl className="mt-2 grid gap-x-3.5 gap-y-2 text-[13px] sm:grid-cols-[150px_1fr]">
          <dt className="font-medium">When</dt>
          <dd className="text-zinc-400">After {TEST_DAYS} days and at least {TEST_TRADES} closed trades in every approach. Before that, &quot;ahead now&quot; can still change.</dd>
          <dt className="font-medium">Winner</dt>
          <dd className="text-zinc-400">The approach with the highest profit per trade, after charges.</dd>
          <dt className="font-medium">If close</dt>
          <dd className="text-zinc-400">When two are within 0.3%, the one whose total wins are bigger compared to its total losses (profit factor) wins.</dd>
          <dt className="font-medium">After that</dt>
          <dd className="text-zinc-400">The winner stays, the other three are removed. Telegram alerts move to the winner.</dd>
          <dt className="font-medium">Fair test</dt>
          <dd className="text-zinc-400">All 4 approaches trade the same patterns on the same days, so only the buy and sell rule is different.</dd>
        </dl>
      </details>
    </section>
  );
}
