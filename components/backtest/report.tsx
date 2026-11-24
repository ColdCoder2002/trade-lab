"use client";

import { motion } from "motion/react";
import { useState } from "react";

import { money, rupees, signed } from "@/lib/format";
import type { Term } from "@/lib/backtest/glossary";
import type { BacktestResult, ChargesBreakdown, Summary } from "@/lib/backtest/types";
import { Info } from "@/components/backtest/info";
import { istLabel } from "@/components/chart/chart-theme";

const tone = (v: string | number | null) => (v === null ? "" : Number(v) >= 0 ? "text-emerald-400" : "text-red-400");
const pct = (v: string | null) => (v === null ? "—" : `${signed(v)}%`);

const item = { hidden: { opacity: 0, y: 8 }, show: { opacity: 1, y: 0, transition: { duration: 0.25 } } };

function Stat({ label, term, value, className = "", sub }: { label: string; term: Term; value: string; className?: string; sub?: string }) {
  return (
    <motion.div variants={item} className="rounded-xl border border-zinc-800 bg-zinc-900/30 p-3">
      <div className="flex items-center gap-1.5 text-[11px] text-zinc-500">
        <span className="truncate">{label}</span>
        <Info term={term} label={label} />
      </div>
      <div className={`text-base font-semibold tabular-nums sm:text-lg ${className}`}>{value}</div>
      {sub && <div className="truncate text-[11px] text-zinc-500 tabular-nums">{sub}</div>}
    </motion.div>
  );
}

export function SummaryCards({ r }: { r: BacktestResult }) {
  const [more, setMore] = useState(false);
  const s = r.summary;
  const st = s.stats;
  return (
    <div>
      <motion.div
        key={`${r.symbol}-${r.strategy.id}-${s.final_equity}`}
        initial="hidden"
        animate="show"
        transition={{ staggerChildren: 0.03 }}
        className="grid grid-cols-2 gap-2 sm:grid-cols-4"
      >
        <Stat label="Net return" term="netReturn" value={pct(s.return_pct)} className={tone(s.return_pct)} sub={rupees(s.net_pnl, true)} />
        <Stat label="CAGR" term="cagr" value={pct(s.cagr_pct)} className={tone(s.cagr_pct)} />
        <Stat label="Max drawdown" term="maxDrawdown" value={`-${money(s.max_drawdown_pct)}%`} className="text-red-400" sub={rupees(`-${s.max_drawdown}`)} />
        <Stat label="Win rate" term="winRate" value={`${money(st.win_rate_pct)}%`} sub={`${st.wins} won · ${st.losses} lost`} />
        <Stat label="Trades" term="trades" value={String(st.trades)} sub={`avg ${money(st.avg_bars_held)} bars`} />
        <Stat label="Profit factor" term="profitFactor" value={st.profit_factor ?? "∞"} />
        <Stat label="Buy & hold" term="buyHold" value={pct(r.buy_hold_pct)} className={tone(r.buy_hold_pct)} />
        <Stat label="Nifty 50" term="nifty" value={pct(r.nifty_pct)} className={tone(r.nifty_pct)} />
        {more && (
          <>
            <Stat label="Gross return" term="grossReturn" value={pct(s.gross_return_pct)} className={tone(s.gross_return_pct)} sub={rupees(s.gross_pnl, true)} />
            <Stat label="Final value" term="finalValue" value={rupees(s.final_equity)} sub={`from ${rupees(s.capital)}`} />
            <Stat label="Sharpe / Sortino" term="sharpe" value={`${s.sharpe.toFixed(2)} / ${s.sortino.toFixed(2)}`} />
            <Stat label="Calmar" term="calmar" value={s.calmar ?? "—"} />
            <Stat label="Expectancy" term="expectancy" value={rupees(st.expectancy, true)} className={tone(st.expectancy)} />
            <Stat label="Exposure" term="exposure" value={`${money(s.exposure_pct)}%`} sub={`losing streak ${st.longest_losing_streak}`} />
            <Stat label="Avg win / loss" term="avgWinLoss" value={`${rupees(st.avg_win)} / ${rupees(st.avg_loss)}`} />
            <Stat label="Total charges" term="charges" value={rupees(s.charges.total)} />
          </>
        )}
      </motion.div>
      <button type="button" onClick={() => setMore(!more)} className="mt-2 text-xs text-sky-400 hover:underline" aria-expanded={more}>
        {more ? "Fewer stats" : "More stats"}
      </button>
    </div>
  );
}

const CHARGE_ROWS: { key: keyof ChargesBreakdown; label: string }[] = [
  { key: "brokerage", label: "Brokerage" },
  { key: "stt", label: "STT" },
  { key: "exchange", label: "Exchange txn" },
  { key: "sebi", label: "SEBI fee" },
  { key: "stamp", label: "Stamp duty" },
  { key: "gst", label: "GST" },
  { key: "dp", label: "DP charges" },
];

export function ChargesTable({ c }: { c: ChargesBreakdown }) {
  return (
    <table className="w-full text-sm tabular-nums">
      <tbody>
        {CHARGE_ROWS.map((row) => (
          <tr key={row.key} className="border-b border-zinc-800/60">
            <td className="py-1.5 text-zinc-400">{row.label}</td>
            <td className="py-1.5 text-right">{rupees(c[row.key])}</td>
          </tr>
        ))}
        <tr>
          <td className="py-1.5 font-medium">Total</td>
          <td className="py-1.5 text-right font-medium">{rupees(c.total)}</td>
        </tr>
      </tbody>
    </table>
  );
}

function Mini({ title, s }: { title: string; s: Summary }) {
  return (
    <div className="rounded-xl border border-zinc-800 p-3 text-sm">
      <div className="mb-2 text-xs font-medium text-zinc-400">{title}</div>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 tabular-nums">
        <dt className="text-zinc-500">Return</dt>
        <dd className={`text-right ${tone(s.return_pct)}`}>{pct(s.return_pct)}</dd>
        <dt className="text-zinc-500">CAGR</dt>
        <dd className={`text-right ${tone(s.cagr_pct)}`}>{pct(s.cagr_pct)}</dd>
        <dt className="text-zinc-500">Max DD</dt>
        <dd className="text-right text-red-400">-{money(s.max_drawdown_pct)}%</dd>
        <dt className="text-zinc-500">Win rate</dt>
        <dd className="text-right">{money(s.stats.win_rate_pct)}%</dd>
        <dt className="text-zinc-500">Trades</dt>
        <dd className="text-right">{s.stats.trades}</dd>
      </dl>
    </div>
  );
}

export function TrainTest({ r }: { r: BacktestResult }) {
  if (!r.train || !r.test || !r.split_t) return null;
  return (
    <div>
      <p className="mb-2 text-xs text-zinc-500">
        Split on {istLabel(r.split_t, false)}: if the test part is much worse than the train part, the rules may only fit the past.
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <Mini title="Train (first 70%)" s={r.train} />
        <Mini title="Test (last 30%)" s={r.test} />
      </div>
    </div>
  );
}

export function Notes({ r }: { r: BacktestResult }) {
  if (!r.notes.length) return null;
  return (
    <ul className="space-y-1">
      {r.notes.map((n, i) => (
        <li
          key={`${n.code}-${i}`}
          className={`rounded-lg px-3 py-2 text-xs ${n.code === "possible_split" ? "bg-amber-500/10 text-amber-300" : "bg-zinc-900 text-zinc-400"}`}
        >
          {n.message}
        </li>
      ))}
    </ul>
  );
}
