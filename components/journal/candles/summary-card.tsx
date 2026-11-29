"use client";

/** One approach's summary: total profit (booked + running) with its curve, today, trades won
 * (ring), profit per trade, days held, average win vs loss, best / worst, charges. */

import { motion } from "motion/react";

import { CountUp, inr, pc } from "@/components/journal/candles/parts";
import type { Summary } from "@/lib/journal/patterns";

const RING = 2 * Math.PI * 18;

function Spark({ points, color }: { points: { value: number }[]; color: string }) {
  const W = 300;
  const H = 96;
  const pad = 6;
  const vals = [0, ...points.map((p) => p.value)];
  const max = Math.max(...vals);
  const min = Math.min(...vals);
  const span = max - min || 1;
  const xy = vals.map((v, i) => [pad + (i * (W - 2 * pad)) / Math.max(1, vals.length - 1), H - pad - ((v - min) / span) * (H - 2 * pad)]);
  const d = xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  const last = xy[xy.length - 1];
  const zero = H - pad - ((0 - min) / span) * (H - 2 * pad);
  const id = `spark-${color.slice(1)}`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="block h-24 w-full" role="img" aria-label="Total profit over time">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity="0.35" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <line x1={pad} x2={W - pad} y1={zero} y2={zero} stroke="#3f3f46" strokeDasharray="3 4" />
      <path d={`${d} L${last[0]} ${H - pad} L${pad} ${H - pad} Z`} fill={`url(#${id})`} />
      <motion.path key={d} d={d} fill="none" stroke={color} strokeWidth={2.5} initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1 }} />
      <circle cx={last[0]} cy={last[1]} r={4.5} fill={color} />
    </svg>
  );
}

function Tile({ label, cls, children, sub }: { label: string; cls: string; children: React.ReactNode; sub: string }) {
  return (
    <motion.div whileHover={{ y: -3 }} className={`flex flex-col gap-0.5 rounded-2xl border p-3 ${cls}`}>
      <span className="text-[11px] font-semibold tracking-wide">{label}</span>
      {children}
      <span className="text-[11px] text-zinc-500">{sub}</span>
    </motion.div>
  );
}

export function SummaryCard({ s, color, firstDay }: { s: Summary; color: string; firstDay: string }) {
  const win = s.winRate ?? 0;
  const m = Math.max(Math.abs(s.avgWin ?? 0), Math.abs(s.avgLoss ?? 0)) * 1.15 || 1;
  const parts = Math.abs(s.booked) + Math.abs(s.running) || 1;
  return (
    <section aria-label="Summary" className="relative overflow-hidden rounded-3xl border border-zinc-800 bg-zinc-900 p-4 sm:p-5" style={{ backgroundImage: `radial-gradient(500px 180px at 0% 0%, ${color}24, transparent 70%)` }}>
      <div className="grid items-center gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div>
          <div className="text-[13px] text-zinc-400">Total profit</div>
          <CountUp value={s.total} format={(v) => inr(v)} className={`block text-[32px] font-bold leading-tight sm:text-[38px] ${s.total >= 0 ? "text-emerald-400" : "text-rose-400"}`} />
          <div className="mb-1.5 mt-2.5 flex h-2 overflow-hidden rounded bg-zinc-800" aria-hidden="true">
            <motion.div className="h-full bg-emerald-400" animate={{ width: `${(Math.abs(s.booked) / parts) * 100}%` }} transition={{ duration: 0.7 }} />
            <motion.div className="h-full bg-teal-700" animate={{ width: `${(Math.abs(s.running) / parts) * 100}%` }} transition={{ duration: 0.7 }} />
          </div>
          <div className="flex flex-wrap gap-3 text-xs text-zinc-400">
            <span>
              <i className="mr-1 inline-block h-2 w-2 rounded-sm bg-emerald-400 align-middle" />
              Booked <b className="text-zinc-100">{inr(s.booked)}</b>
            </span>
            <span>
              <i className="mr-1 inline-block h-2 w-2 rounded-sm bg-teal-700 align-middle" />
              Running <b className="text-zinc-100">{inr(s.running)}</b>
            </span>
            <span>after charges</span>
          </div>
        </div>
        <div className="rounded-2xl border border-zinc-800 bg-zinc-950/60 px-3 py-2.5">
          <div className="flex justify-between text-xs text-zinc-500">
            <span>Profit over time</span>
            <span>{firstDay} → today</span>
          </div>
          <Spark points={s.curve} color={color} />
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <Tile label="TODAY" cls="border-teal-400/25 bg-teal-400/[0.08] text-teal-300" sub={`on ${s.runningN} running trade${s.runningN === 1 ? "" : "s"}`}>
          <CountUp value={s.today} format={(v) => inr(v)} className={`text-[22px] font-bold ${s.today >= 0 ? "text-emerald-400" : "text-rose-400"}`} />
        </Tile>
        <Tile label="TRADES WON" cls="border-emerald-400/25 bg-emerald-400/[0.08] text-emerald-300" sub={`${s.closedN ? `${win}% · ` : ""}${s.closedN - s.won} hit SL or lost`}>
          <span className="flex items-center gap-2.5">
            <svg viewBox="0 0 44 44" className="h-11 w-11 shrink-0 -rotate-90" aria-hidden="true">
              <circle cx="22" cy="22" r="18" fill="none" stroke="#27272a" strokeWidth="5" />
              <motion.circle cx="22" cy="22" r="18" fill="none" stroke="#34d399" strokeWidth="5" strokeLinecap="round" strokeDasharray={RING} animate={{ strokeDashoffset: RING * (1 - win / 100) }} initial={{ strokeDashoffset: RING }} transition={{ duration: 0.9 }} />
            </svg>
            <span className="text-[22px] font-bold text-zinc-100">
              {s.won} of {s.closedN}
            </span>
          </span>
        </Tile>
        <Tile label="PROFIT PER TRADE" cls="border-violet-400/30 bg-violet-400/10 text-violet-300" sub="closed trades, after charges">
          <CountUp value={s.perTrade ?? 0} format={(v) => (s.perTrade === null ? "—" : pc(v))} className={`text-[22px] font-bold ${(s.perTrade ?? 0) >= 0 ? "text-emerald-400" : "text-rose-400"}`} />
        </Tile>
        <Tile label="DAYS HELD" cls="border-amber-400/25 bg-amber-400/[0.08] text-amber-300" sub="average, market days">
          <span className="text-[22px] font-bold text-zinc-100">{s.avgDays ?? "—"}</span>
        </Tile>
      </div>

      <div className="mt-4 space-y-2 text-[13px]">
        {(
          [
            ["Average win", s.avgWin, "bg-gradient-to-r from-emerald-600 to-emerald-400", "text-emerald-400"],
            ["Average loss", s.avgLoss, "bg-gradient-to-r from-rose-700 to-rose-400", "text-rose-400"],
          ] as const
        ).map(([k, v, bar, cls]) => (
          <div key={k} className="grid grid-cols-[100px_minmax(0,1fr)_56px] items-center gap-2.5">
            <span className="text-zinc-400">{k}</span>
            <div className="h-2.5 overflow-hidden rounded bg-zinc-800">
              <motion.div className={`h-full rounded ${bar}`} animate={{ width: `${(Math.abs(v ?? 0) / m) * 100}%` }} initial={{ width: 0 }} transition={{ duration: 0.8 }} />
            </div>
            <span className={`text-right ${cls}`}>{pc(v)}</span>
          </div>
        ))}
        {s.avgWin !== null && s.avgLoss ? <p className="text-xs text-zinc-500">A win is {(s.avgWin / Math.abs(s.avgLoss)).toFixed(1)}× the size of a loss.</p> : null}
      </div>

      <div className="mt-4 flex flex-wrap gap-2 text-xs">
        <span className="rounded-full border border-zinc-700 px-2.5 py-1 text-zinc-300">
          Best <b className="text-emerald-400">{s.best ? `${s.best.symbol} ${pc(s.best.net)}` : "—"}</b>
        </span>
        <span className="rounded-full border border-zinc-700 px-2.5 py-1 text-zinc-300">
          Worst <b className="text-rose-400">{s.worst ? `${s.worst.symbol} ${pc(s.worst.net)}` : "—"}</b>
        </span>
        <span className="rounded-full border border-zinc-700 px-2.5 py-1 text-zinc-300">
          Charges paid <b className="text-zinc-100">{inr(s.charges, false)}</b>
        </span>
      </div>

      <details className="group mt-4 border-t border-zinc-800 pt-2.5">
        <summary className="flex min-h-8 cursor-pointer list-none items-center gap-1.5 text-[13px] text-sky-300 [&::-webkit-details-marker]:hidden">
          What do these numbers mean? <span className="text-[11px] transition-transform group-open:rotate-180">▾</span>
        </summary>
        <dl className="mt-2 grid gap-x-3.5 gap-y-2 text-[13px] sm:grid-cols-[150px_1fr]">
          <dt className="font-medium">Total profit</dt>
          <dd className="text-zinc-400">Booked profit of closed trades plus the profit of running trades at today&apos;s close. Every trade is ₹1,00,000. Charges are already taken off.</dd>
          <dt className="font-medium">Profit over time</dt>
          <dd className="text-zinc-400">How the booked profit grew as trades closed, ending at today&apos;s total.</dd>
          <dt className="font-medium">Today</dt>
          <dd className="text-zinc-400">How much the running trades made or lost on the latest day.</dd>
          <dt className="font-medium">Trades won</dt>
          <dd className="text-zinc-400">Closed trades that ended in profit, out of all closed trades. The ring fills with the win %.</dd>
          <dt className="font-medium">Profit per trade</dt>
          <dd className="text-zinc-400">The average result of a closed trade, wins and losses together. This number decides the winner.</dd>
          <dt className="font-medium">Average win / loss</dt>
          <dd className="text-zinc-400">How big a winning and a losing trade are on average. Green longer than red is good.</dd>
          <dt className="font-medium">Days held</dt>
          <dd className="text-zinc-400">How long a trade stays open on average, in market days.</dd>
        </dl>
      </details>
    </section>
  );
}
