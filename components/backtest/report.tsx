"use client";

import { motion } from "motion/react";
import { useState } from "react";

import { money, rupees, signed } from "@/lib/format";
import type { Term } from "@/lib/backtest/glossary";
import { CHARGE_INFO, CHARGE_KEYS, holdLabel, holding, type ChargeKey } from "@/lib/backtest/report";
import type { BacktestResult, Summary } from "@/lib/backtest/types";
import { Info } from "@/components/backtest/info";
import { CountUp } from "@/components/common/count-up";
import { istLabel } from "@/components/chart/chart-theme";

const tone = (v: string | number | null) => (v === null ? "" : Number(v) >= 0 ? "text-emerald-400" : "text-red-400");
const pct = (v: string | null) => (v === null ? "—" : `${signed(v)}%`);

const item = { hidden: { opacity: 0, y: 8 }, show: { opacity: 1, y: 0, transition: { duration: 0.25 } } };

function Stat({ label, term, value, className = "", sub }: { label: string; term: Term; value: React.ReactNode; className?: string; sub?: string }) {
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
  const hold = holding(r.trades);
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
        <Stat label="Net return" term="netReturn" value={<CountUp value={Number(s.return_pct)} format={(n) => pct(n.toFixed(2))} />} className={tone(s.return_pct)} sub={rupees(s.net_pnl, true)} />
        <Stat label="CAGR" term="cagr" value={<CountUp value={Number(s.cagr_pct)} format={(n) => pct(n.toFixed(2))} />} className={tone(s.cagr_pct)} />
        <Stat label="Max drawdown" term="maxDrawdown" value={<CountUp value={Number(s.max_drawdown_pct)} format={(n) => `-${money(n)}%`} />} className="text-red-400" sub={rupees(`-${s.max_drawdown}`)} />
        <Stat label="Win rate" term="winRate" value={<CountUp value={Number(st.win_rate_pct)} format={(n) => `${money(n)}%`} />} sub={`${st.wins} won · ${st.losses} lost`} />
        <Stat label="Trades" term="trades" value={String(st.trades)} sub={hold ? `avg hold ${holdLabel(hold.avg)}` : undefined} />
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
            <Stat label="After tax (est.)" term="afterTax" value={pct(r.tax.after_tax_return_pct)} className={tone(r.tax.after_tax_return_pct)} sub={`tax ${rupees(r.tax.total)}`} />
          </>
        )}
      </motion.div>
      <button type="button" onClick={() => setMore(!more)} className="mt-2 text-xs text-sky-400 hover:underline" aria-expanded={more}>
        {more ? "Fewer stats" : "More stats"}
      </button>
    </div>
  );
}

/** Every charge as a dropdown: what it is, who takes it, how it is worked out, how much it cost. */
export function ChargesPanel({ r }: { r: BacktestResult }) {
  const [open, setOpen] = useState<ChargeKey | null>(null);
  const c = r.summary.charges;
  const total = Number(c.total);
  const trades = r.trades.length;
  const gross = Number(r.summary.gross_pnl);
  return (
    <div className="space-y-3">
      <p className="text-sm text-zinc-400">
        Total <span className="font-semibold text-zinc-100">{rupees(c.total)}</span> on {trades} trade{trades === 1 ? "" : "s"}
        {trades > 0 && <> (about {rupees(total / trades)} per trade)</>}
        {gross > 0 && <>, which took {((total / gross) * 100).toFixed(1)}% of the gross profit</>}. Tap a charge to see how it works.
      </p>
      <ul className="divide-y divide-zinc-800 rounded-xl border border-zinc-800">
        {CHARGE_KEYS.map((k) => {
          const amount = Number(c[k]);
          const share = total ? (amount / total) * 100 : 0;
          const info = CHARGE_INFO[k];
          return (
            <li key={k}>
              <button type="button" onClick={() => setOpen(open === k ? null : k)} aria-expanded={open === k} className="flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm hover:bg-zinc-900/60">
                <span className={`text-zinc-500 transition-transform ${open === k ? "rotate-90" : ""}`}>›</span>
                <span className="flex-1">{info.label}</span>
                <span className="hidden w-24 sm:block">
                  <span className="block h-1.5 rounded-full bg-zinc-800">
                    <span className="block h-full rounded-full bg-amber-500/70" style={{ width: `${share}%` }} />
                  </span>
                </span>
                <span className="w-12 text-right text-xs text-zinc-500 tabular-nums">{share.toFixed(0)}%</span>
                <span className="w-24 text-right tabular-nums">{rupees(c[k])}</span>
              </button>
              {open === k && (
                <div className="space-y-1 px-9 pb-3 text-xs leading-relaxed text-zinc-400">
                  <p>
                    <span className="text-zinc-300">Charged by:</span> {info.who}
                  </p>
                  <p>
                    <span className="text-zinc-300">How:</span> {info.how}
                  </p>
                  {trades > 0 && (
                    <p>
                      <span className="text-zinc-300">In this test:</span> {rupees(c[k])} in total, about {rupees(amount / trades)} per trade.
                    </p>
                  )}
                </div>
              )}
            </li>
          );
        })}
        <li className="flex justify-between px-3 py-2.5 text-sm font-medium">
          <span className="pl-6">Total</span>
          <span className="tabular-nums">{rupees(c.total)}</span>
        </li>
      </ul>
      <p className="text-[11px] text-zinc-500">Each trade&apos;s own breakdown is in the trade list (tap a trade). Older trades use the rates in force on their dates.</p>
    </div>
  );
}

/** How long trades were held: matters most for long swing tests. */
export function HoldingSummary({ r }: { r: BacktestResult }) {
  const h = holding(r.trades);
  if (!h) return null;
  return (
    <div className="grid grid-cols-3 gap-2 rounded-xl border border-zinc-800 p-3 text-center text-sm">
      {(
        [
          ["Average hold", h.avg],
          ["Shortest", h.shortest],
          ["Longest", h.longest],
        ] as const
      ).map(([label, days]) => (
        <div key={label}>
          <div className="text-[11px] text-zinc-500">{label}</div>
          <div className="font-semibold tabular-nums">{holdLabel(days)}</div>
        </div>
      ))}
    </div>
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
