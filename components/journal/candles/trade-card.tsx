"use client";

/** One stock's trade under the chosen approach, like a holding in a broker app: P&L, the
 * SL → target bar with the buy and today's price, facts, why it was bought, day by day. */

import { useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import Link from "next/link";
import { useState } from "react";

import { inr, pc, price, shortDay, tone } from "@/components/journal/candles/parts";
import { endpoints } from "@/lib/api";
import { barSpot, SKIP_TEXT, STATUS_TEXT, type JSignal, type JTrade } from "@/lib/journal/patterns";
import type { ApproachCode } from "@/lib/patterns/types";

const AV = ["#fbbf24", "#60a5fa", "#a78bfa", "#22d3ee", "#34d399", "#f472b6", "#fb923c"];
const avColor = (s: string) => AV[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % AV.length];
const STRIPE: Record<string, string> = { running: "#60a5fa", waiting: "#fbbf24", target: "#34d399", stop: "#fb7185", trail: "#34d399", time: "#a1a1aa", not_bought: "#52525b", skipped: "#52525b" };
const PILL: Record<string, string> = {
  running: "bg-sky-400/15 text-sky-300",
  waiting: "bg-amber-400/15 text-amber-300",
  target: "bg-emerald-400/15 text-emerald-300",
  stop: "bg-rose-400/15 text-rose-300",
  trail: "bg-emerald-400/15 text-emerald-300",
  time: "bg-zinc-700/60 text-zinc-300",
  not_bought: "bg-zinc-700/60 text-zinc-400",
  skipped: "bg-zinc-700/60 text-zinc-400",
};
const CHECKS = ["Volume", "Delivery", "Big candle", "Uptrend (200 DMA)", "Near support", "RSI", "Nifty 50"];

function Facts({ items }: { items: [string, string, string?][] }) {
  return (
    <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-3">
      {items.map(([k, v, cls]) => (
        <div key={k} className="rounded-xl border border-zinc-800/70 bg-zinc-950/70 px-2.5 py-2">
          <div className="text-xs text-zinc-500">{k}</div>
          <div className={`text-sm font-semibold ${cls ?? ""}`}>{v}</div>
        </div>
      ))}
    </div>
  );
}

function Days({ id, code }: { id: number; code: ApproachCode }) {
  const q = useQuery({ queryKey: ["pattern-journal-days", id, code], queryFn: () => endpoints.patternJournalDays(id, code), staleTime: 10 * 60_000 });
  if (q.isLoading) return <p className="mt-2 text-xs text-zinc-500">Loading…</p>;
  if (!q.data?.length) return <p className="mt-2 text-xs text-zinc-500">No days yet.</p>;
  return (
    <table className="mt-2 w-full text-[13px] tabular-nums">
      <thead className="text-zinc-500">
        <tr>
          <th className="py-1.5 text-left font-medium">Day</th>
          <th className="py-1.5 text-right font-medium">Close</th>
          <th className="py-1.5 text-right font-medium">Day&apos;s profit</th>
          <th className="py-1.5 text-right font-medium">Total</th>
          <th className="py-1.5 text-right font-medium">SL</th>
        </tr>
      </thead>
      <tbody>
        {q.data.map((d, i) => {
          const moved = i > 0 && d.stop !== q.data[i - 1].stop;
          return (
            <tr key={d.day} className="border-t border-zinc-800">
              <td className="py-1.5">
                {shortDay(d.day)}
                {i === 0 ? " · bought" : ""}
              </td>
              <td className="py-1.5 text-right">{price(d.close)}</td>
              <td className={`py-1.5 text-right ${tone(d.day_rs)}`}>{inr(d.day_rs)}</td>
              <td className={`py-1.5 text-right ${tone(d.total_rs)}`}>{inr(d.total_rs)}</td>
              <td className={`py-1.5 text-right ${moved ? "text-amber-300" : ""}`}>{price(d.stop)}</td>
            </tr>
          );
        })}
      </tbody>
      <tfoot>
        <tr>
          <td colSpan={5} className="pt-1.5 text-[11px] text-zinc-500">
            Before charges. A yellow SL moved up that day.
          </td>
        </tr>
      </tfoot>
    </table>
  );
}

function More({ title, children }: { title: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-2.5 border-t border-zinc-800 pt-2">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-8 items-center gap-1.5 text-[13px] text-sky-300">
        {title} <span className={`text-[11px] transition-transform ${open ? "rotate-180" : ""}`}>▾</span>
      </button>
      {open && (
        <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
          {children}
        </motion.div>
      )}
    </div>
  );
}

export function TradeCard({ s, t, code }: { s: JSignal; t: JTrade; code: ApproachCode }) {
  const spot = barSpot(t);
  const bought = t.entry !== null;
  const final = !["running", "waiting"].includes(t.status);
  const away = s.buy_above !== null && t.last !== null ? s.buy_above - t.last : null;
  const lab = `/backtest/patterns?symbol=${encodeURIComponent(s.symbol)}&pattern=${s.pattern}&approach=${code}`;
  return (
    <motion.article
      layout
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      whileHover={{ y: -2 }}
      className="relative overflow-hidden rounded-3xl border border-zinc-800 bg-zinc-900 py-4 pl-5 pr-4 hover:border-zinc-700"
      aria-label={`${s.symbol} ${s.pattern_name}`}
    >
      <span className="absolute inset-y-0 left-0 w-1" style={{ background: STRIPE[t.status] }} aria-hidden="true" />
      <div className="flex items-start justify-between gap-3">
        <span className="flex min-w-0 items-center gap-2.5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-[10px] font-extrabold text-zinc-950" style={{ background: avColor(s.symbol) }}>
            {s.symbol.slice(0, 4)}
          </span>
          <span className="min-w-0">
            <span className="block text-[17px] font-bold leading-tight">{s.symbol}</span>
            <span className="block truncate text-xs text-zinc-500">{s.name}</span>
          </span>
        </span>
        <span className="text-right">
          {bought && <span className={`block text-lg font-bold ${tone(t.net_rs)}`}>{inr(t.net_rs)}</span>}
          <span className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${PILL[t.status]}`}>
            {t.status === "running" ? `Running · day ${t.days ?? 1}` : t.status === "waiting" ? `Waiting · till ${shortDay(s.buy_until)}` : `${STATUS_TEXT[t.status]}${t.exit_day && bought ? ` · ${shortDay(t.exit_day)}` : ""}`}
          </span>
        </span>
      </div>

      <div className="mt-1.5 flex flex-wrap justify-between gap-x-3 text-[13px]">
        <span>
          {s.pattern_name} · formed {shortDay(s.formed)} · <span className="text-amber-300">★{s.rank}</span>
        </span>
        {bought && (
          <span className={tone(t.net)}>
            {pc(t.net, 2)}
            {t.status === "running" && t.today_rs !== null ? ` · today ${inr(t.today_rs)}` : ""}
          </span>
        )}
      </div>

      {t.status === "waiting" && (
        <>
          <p className="mt-2 text-[13px]">
            Buys only if the price crosses <b>₹{price(s.buy_above)}</b> by <b>{shortDay(s.buy_until)}</b>
            {away !== null && away > 0 ? (
              <>
                . Now ₹{price(t.last)}, <span className="text-amber-300">₹{price(away)} away</span>.
              </>
            ) : (
              "."
            )}
          </p>
          <p className="mt-1 text-xs text-zinc-500">Approaches A1 / A2 buy at the next open instead, so they may already be running.</p>
        </>
      )}

      {!bought && final && <p className="mt-2 text-[13px] text-zinc-400">Not bought: {SKIP_TEXT[t.skip ?? ""] ?? t.skip ?? "the rule did not allow it"}. No profit or loss.</p>}

      {bought && (
        <>
          <p className="mt-0.5 text-[13px] text-zinc-500">
            Bought {t.qty} shares at ₹{price(t.entry)} on {shortDay(t.entry_day)}
            {final ? ` · sold at ₹${price(t.exit)} · ${t.days} days` : ""}
          </p>
          {spot && (
            <>
              <div className="relative mb-6 mt-7 h-2 rounded bg-gradient-to-r from-rose-700 via-zinc-700 to-emerald-600" role="img" aria-label={`Price is ${Math.round(spot.now)}% of the way from the stop-loss to the ${t.target === null ? "best price" : "target"}`}>
                <span className="absolute -top-1.5 h-5 w-[3px] -translate-x-1/2 rounded bg-sky-400" style={{ left: `${spot.entry}%` }}>
                  <span className="absolute bottom-6 left-1/2 -translate-x-1/2 whitespace-nowrap text-xs text-sky-300">Buy {price(t.entry)}</span>
                </span>
                <motion.span className="absolute -top-1.5 h-5 w-1 -translate-x-1/2 rounded bg-white shadow-[0_0_8px_rgba(255,255,255,.6)]" initial={{ left: "0%" }} animate={{ left: `${spot.now}%` }} transition={{ duration: 1.1, ease: [0.2, 0.8, 0.2, 1] }}>
                  <span className="absolute left-1/2 top-6 -translate-x-1/2 whitespace-nowrap text-xs font-semibold">
                    {final ? "Sold" : "Now"} {price(t.last)}
                  </span>
                </motion.span>
              </div>
              <div className="flex flex-wrap justify-between gap-2 text-[13px]">
                <span className="text-rose-400">
                  SL ₹{price(t.cur_stop ?? t.stop)} {t.entry && t.cur_stop ? `(${pc(((t.cur_stop - t.entry) / t.entry) * 100)})` : ""}
                </span>
                <span className="text-emerald-400">{t.target !== null ? `Target ₹${price(t.target)} (${pc(((t.target - (t.entry ?? 0)) / (t.entry ?? 1)) * 100)})` : "No target · trailing SL"}</span>
              </div>
            </>
          )}
          <Facts
            items={[
              ["Highest since buy", t.high === null ? "—" : `${price(t.high)}`, "text-emerald-300"],
              ["Lowest since buy", t.low === null ? "—" : `${price(t.low)}`, "text-rose-300"],
              [final ? "Sold on" : "Exit by", final ? shortDay(t.exit_day) : shortDay(t.exit_by)],
              ["Invested", inr((t.qty ?? 0) * (t.entry ?? 0), false)],
              ["Charges", inr(((t.qty ?? 0) * (t.entry ?? 0) * (t.cost ?? 0)) / 100, false)],
              ["Before charges", pc(t.gross, 2), tone(t.gross)],
            ]}
          />
        </>
      )}

      <More title={`Why it was bought · ${s.checks ? `${s.checks.n} of 7 checks` : "record"}`}>
        <dl className="mt-1.5 grid gap-x-3.5 gap-y-1.5 text-[13px] sm:grid-cols-[130px_1fr]">
          <dt className="font-medium">Pattern record</dt>
          <dd className="text-zinc-400">
            {s.symbol}&apos;s ★{s.rank} pattern: {s.edge_trades} past trades, {s.edge_win.toFixed(0)}% won, {pc(s.edge_avg, 2)} per trade after charges (rule B1, whole history).
          </dd>
          <dt className="font-medium">Buy</dt>
          <dd className="text-zinc-400">{code.startsWith("A") ? "At the next day's open after the pattern." : `When the price crossed the pattern's high (₹${price(s.buy_above)}) within 2 days.`}</dd>
          <dt className="font-medium">Stop-loss</dt>
          <dd className="text-zinc-400">Just under the pattern&apos;s low (0.2 ATR below). {code.endsWith("2") ? "From +1R it moves to the buy price, then 2 ATR behind the best price." : ""}</dd>
          <dt className="font-medium">Target</dt>
          <dd className="text-zinc-400">{code.endsWith("1") ? "Twice the risk, or the last swing high when nearer. Sold after 15 days if neither is hit." : "None: the trailing SL decides, 30 days at most."}</dd>
        </dl>
        {s.checks && (
          <ul className="mt-2 grid gap-x-4 gap-y-1 text-[13px] sm:grid-cols-2">
            {CHECKS.map((name, i) => (
              <li key={name}>
                <span className={s.checks?.ok[i] ? "text-emerald-400" : s.checks?.ok[i] === false ? "text-rose-400" : "text-zinc-500"}>{s.checks?.ok[i] ? "✓" : s.checks?.ok[i] === false ? "✕" : "–"}</span> {name}
              </li>
            ))}
          </ul>
        )}
        <Link href={lab} className="mt-2 inline-block text-xs text-sky-300 hover:underline">
          Open in the Pattern Lab →
        </Link>
      </More>
      {bought && (
        <More title="Day by day">
          <Days id={s.id} code={code} />
        </More>
      )}
    </motion.article>
  );
}
