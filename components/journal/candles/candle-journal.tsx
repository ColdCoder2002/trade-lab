"use client";

/** Journal → Candlestick: every ★ top pattern traded on paper 4 ways (A1 / A2 / B1 / B2), shown
 * one approach at a time like a broker's holdings: summary, running / waiting / closed trades,
 * and the 6-month test of which approach wins (approved mockup: docs/mockups/journal-candlestick.html). */

import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";

import { ApproachPicker, shortDay } from "@/components/journal/candles/parts";
import { SummaryCard } from "@/components/journal/candles/summary-card";
import { TestProgress } from "@/components/journal/candles/test-progress";
import { TradeCard } from "@/components/journal/candles/trade-card";
import { WeekCard } from "@/components/journal/candles/week-card";
import { endpoints } from "@/lib/api";
import { progress, rowsFor, summary, type Summary } from "@/lib/journal/patterns";
import { APPROACH_CODES, APPROACH_COLOR, APPROACH_INFO, readApproach } from "@/lib/patterns/approach";
import type { ApproachCode } from "@/lib/patterns/types";

type Tab = "running" | "waiting" | "closed";
const KEY = "tl.journal.approach";
const DOT: Record<Tab, string> = { running: "bg-sky-400", waiting: "bg-amber-400", closed: "bg-zinc-400" };

export function CandleJournal() {
  const q = useQuery({ queryKey: ["pattern-journal"], queryFn: endpoints.patternJournal, staleTime: 5 * 60_000 });
  const [code, setCodeState] = useState<ApproachCode>(() => (typeof window === "undefined" ? "B1" : readApproach(window.localStorage.getItem(KEY))));
  const [tab, setTab] = useState<Tab>("running");
  // a link from the Sunday Telegram report opens that week
  const [week] = useState<string | null>(() => (typeof window === "undefined" ? null : new URL(window.location.href).searchParams.get("week")));
  const setCode = (c: ApproachCode) => {
    setCodeState(c);
    try {
      window.localStorage.setItem(KEY, c);
    } catch {
      // not remembered; nothing else depends on it
    }
  };
  const signals = useMemo(() => q.data?.signals ?? [], [q.data]);
  const sums = useMemo(() => Object.fromEntries(APPROACH_CODES.map((c) => [c, summary(signals, c)])) as Record<ApproachCode, Summary>, [signals]);
  const rows = rowsFor(signals, code);
  const approaches = q.data?.approaches?.length ? q.data.approaches : APPROACH_INFO;
  const p = progress(q.data?.started ?? null, new Date());
  const list = rows[tab];

  return (
    <div className="space-y-4">
      <p className="flex items-center gap-2 text-xs text-zinc-400">
        <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400 shadow-[0_0_10px_#34d399]" aria-hidden="true" />
        Every ★ top pattern is bought on paper with ₹1,00,000, in 4 ways{q.data?.updated ? ` · updated ${shortDay(q.data.updated)}` : ""}
      </p>

      <ApproachPicker approaches={approaches} value={code} onChange={setCode} perTrade={Object.fromEntries(APPROACH_CODES.map((c) => [c, sums[c].perTrade]))} />

      {q.isLoading && <p className="py-10 text-center text-sm text-zinc-500">Loading…</p>}
      {q.error && <p className="text-sm text-rose-400">{(q.error as Error).message}</p>}

      {q.data && (
        <>
          {!signals.length && (
            <p className="rounded-2xl border border-zinc-800 bg-zinc-900 px-4 py-6 text-center text-sm text-zinc-400">
              No signals yet. Every evening after the pattern scan, each ★ top pattern that formed is added here and bought on paper 4 ways.
            </p>
          )}
          <WeekCard key={code} code={code} initial={week} />
          <SummaryCard s={sums[code]} color={APPROACH_COLOR[code]} firstDay={shortDay(q.data.started)} />

          <div role="tablist" aria-label="Trade status" className="no-scrollbar flex gap-2 overflow-x-auto">
            {(
              [
                ["running", "Running"],
                ["waiting", "Waiting to buy"],
                ["closed", "Closed"],
              ] as [Tab, string][]
            ).map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`flex min-h-11 shrink-0 items-center gap-2 rounded-full border px-3.5 text-sm transition-colors ${tab === k ? "border-zinc-600 bg-zinc-800 font-semibold text-zinc-100" : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-100"}`}>
                {label}
                <b className={`rounded-full px-2 text-xs text-zinc-950 ${DOT[k]}`}>{rows[k].length}</b>
              </button>
            ))}
          </div>

          <AnimatePresence mode="popLayout">
            <motion.section key={`${code}-${tab}`} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="space-y-3.5" aria-label={`${tab} trades`}>
              {list.length ? (
                list.map((r) => <TradeCard key={r.s.id} s={r.s} t={r.t} code={code} />)
              ) : (
                <p className="rounded-2xl border border-dashed border-zinc-800 px-4 py-6 text-center text-sm text-zinc-500">
                  {tab === "running" ? "No running trades." : tab === "waiting" ? "Nothing waiting to be bought." : "No closed trades yet."}
                </p>
              )}
            </motion.section>
          </AnimatePresence>

          <TestProgress sums={sums} approaches={approaches} day={p.day} started={q.data.started} endsOn={p.endsOn} value={code} onPick={(c) => {
            setCode(c);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }} />
        </>
      )}
    </div>
  );
}
