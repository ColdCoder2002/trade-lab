"use client";

/** "This week" on Journal → Candlestick: the same numbers as the Sunday Telegram report, for the
 * chosen approach, with the previous / next week (mockup docs/mockups/telegram-weekly.html). */

import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";

import { CodeBadge, inr, pc, shortDay, tone } from "@/components/journal/candles/parts";
import { endpoints } from "@/lib/api";
import { STATUS_TEXT } from "@/lib/journal/patterns";
import { APPROACH_CODES, APPROACH_COLOR } from "@/lib/patterns/approach";
import type { ApproachCode } from "@/lib/patterns/types";

const ICON: Record<string, string> = { target: "🎯", stop: "🛑", trail: "📉", time: "⏱" };
const DAY = ["Mon", "Tue", "Wed", "Thu", "Fri"];

function Stat({ label, value, cls = "" }: { label: string; value: string; cls?: string }) {
  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-950/60 px-3 py-2">
      <div className="text-[11px] text-zinc-500">{label}</div>
      <div className={`text-lg font-bold tabular-nums ${cls}`}>{value}</div>
    </div>
  );
}

export function WeekCard({ code, initial }: { code: ApproachCode; initial: string | null }) {
  const [monday, setMonday] = useState<string | null>(initial);
  const q = useQuery({ queryKey: ["pattern-journal-week", code, monday], queryFn: () => endpoints.patternJournalWeek(code, monday), staleTime: 5 * 60_000 });
  const w = q.data;
  const top = Math.max(1, ...(w?.days ?? []).map((d) => Math.abs(d.pnl)));
  const ways = Object.entries(w?.ways ?? {}).filter(([, v]) => v !== null && v !== undefined) as [ApproachCode, number][];
  const best = ways.length ? ways.reduce((a, b) => (b[1] > a[1] ? b : a))[0] : null;
  return (
    <section aria-label="This week" className="rounded-3xl border border-zinc-800 bg-zinc-900 p-4 sm:p-5" style={{ backgroundImage: `radial-gradient(420px 160px at 100% 0%, ${APPROACH_COLOR[code]}1c, transparent 70%)` }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-[17px] font-semibold">
          📅 This week
          {w && (
            <span className="text-sm font-normal text-zinc-400">
              {shortDay(w.start)} – {shortDay(w.end)}
            </span>
          )}
        </h2>
        <div className="flex gap-1.5">
          <button type="button" aria-label="Previous week" disabled={!w} onClick={() => w && setMonday(w.prev)} className="grid h-9 w-9 place-items-center rounded-full border border-zinc-700 text-zinc-300 hover:bg-zinc-800 disabled:opacity-40">
            ◀
          </button>
          <button type="button" aria-label="Next week" disabled={!w?.next} onClick={() => w?.next && setMonday(w.next)} className="grid h-9 w-9 place-items-center rounded-full border border-zinc-700 text-zinc-300 hover:bg-zinc-800 disabled:opacity-40">
            ▶
          </button>
        </div>
      </div>

      {q.isLoading && <p className="mt-3 text-sm text-zinc-500">Loading…</p>}
      <AnimatePresence mode="wait">
        {w && (
          <motion.div key={`${w.start}-${code}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Stat label="New ★ signals" value={String(w.new)} />
              <Stat label="Bought" value={String(w.bought)} />
              <Stat label="Closed" value={`${w.closed.length}${w.not_bought ? ` · ${w.not_bought} not bought` : ""}`} />
              <Stat label="Won" value={w.closed.length ? `${w.won} of ${w.closed.length}` : "—"} cls={w.won ? "text-emerald-400" : ""} />
            </div>
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
              <span>
                Booked <b className={tone(w.booked)}>{inr(w.booked)}</b>
              </span>
              <span>
                Running <b className={tone(w.open_rs)}>{inr(w.open_rs)}</b>
              </span>
              <span>
                Per trade <b className={tone(w.per_trade)}>{pc(w.per_trade)}</b> <span className="text-xs text-zinc-500">after charges</span>
              </span>
            </div>

            <div className="mt-4">
              <div className="mb-1 text-xs text-zinc-500">Day by day (all trades, before charges)</div>
              <div className="grid grid-cols-5 items-end gap-2" style={{ height: 120 }}>
                {w.days.map((d, i) => {
                  const h = (Math.abs(d.pnl) / top) * 70;
                  const up = d.pnl >= 0;
                  return (
                    <div key={d.day} className="flex h-full flex-col items-center justify-end gap-1">
                      <span className={`text-[11px] tabular-nums ${tone(d.pnl)}`}>{d.pnl ? inr(d.pnl) : "—"}</span>
                      <motion.span className={`w-full max-w-12 rounded-t-md ${up ? "bg-gradient-to-t from-emerald-700 to-emerald-400" : "bg-gradient-to-t from-rose-700 to-rose-400"}`} initial={{ height: 0 }} animate={{ height: Math.max(d.pnl ? 4 : 2, h) }} transition={{ duration: 0.6, delay: i * 0.06 }} />
                      <span className="text-[11px] text-zinc-400">{DAY[i]}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {w.closed.length > 0 && (
              <div className="mt-4">
                <div className="mb-1.5 text-sm font-semibold">Closed this week</div>
                <ul className="space-y-1.5" aria-label="Closed this week">
                  {w.closed.map((c, i) => (
                    <li key={`${c.symbol}-${i}`} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-950/60 px-3 py-2 text-[13px]">
                      <span>
                        <span aria-hidden="true">{ICON[c.status] ?? "🚪"}</span> <b>{c.symbol}</b> <span className="text-zinc-500">· {c.pattern_name} · {STATUS_TEXT[c.status]}</span>
                      </span>
                      <span className={tone(c.net_rs)}>
                        {inr(c.net_rs)} ({pc(c.net_pct)}) <span className="text-zinc-500">· {c.days} days</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {w.running.length > 0 && (
              <div className="mt-3 text-[13px]">
                <span className="text-zinc-500">Still running ({w.running.length}): </span>
                {w.running.map((r, i) => (
                  <span key={r.symbol}>
                    {i ? " · " : ""}
                    {r.symbol} <span className={tone(r.net_rs)}>{inr(r.net_rs)}</span>
                  </span>
                ))}
              </div>
            )}

            <div className="mt-4">
              <div className="mb-1.5 text-xs text-zinc-500">All 4 ways this week (per closed trade)</div>
              <div className="flex flex-wrap gap-2">
                {APPROACH_CODES.map((c) => (
                  <span key={c} className={`flex items-center gap-1.5 rounded-full border px-2 py-1 text-[13px] ${c === code ? "border-zinc-600 bg-zinc-800" : "border-zinc-800"}`}>
                    <CodeBadge code={c} size={22} />
                    <span className={tone(w.ways[c] ?? null)}>{pc(w.ways[c] ?? null)}</span>
                    {best === c && <span aria-label="best this week">🏅</span>}
                  </span>
                ))}
              </div>
            </div>
            {!w.new && !w.bought && !w.closed.length && !w.running.length && <p className="mt-3 text-sm text-zinc-500">Nothing happened in this week.</p>}
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
