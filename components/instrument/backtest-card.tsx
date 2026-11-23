"use client";

import { motion } from "motion/react";
import { useState } from "react";

import { money, rupees, signed } from "@/lib/format";

export type Trade = {
  entry_day: string;
  entry_price: string;
  exit_day: string;
  exit_price: string;
  qty: number;
  pnl: string;
  pnl_pct: string;
  is_open: boolean;
};

export type BacktestResult = {
  symbol: string;
  fast: number;
  slow: number;
  start_day: string;
  end_day: string;
  capital: string;
  final_equity: string;
  total_return_pct: string;
  cagr_pct: string;
  max_drawdown_pct: string;
  win_rate_pct: string;
  buy_hold_return_pct: string;
  closed_trades: number;
  trades: Trade[];
  fast_line: { time: string; value: string }[];
  slow_line: { time: string; value: string }[];
};

const statAnim = {
  hidden: { opacity: 0, y: 10 },
  show: { opacity: 1, y: 0, transition: { duration: 0.3 } },
};

function Stat({ label, value, tone }: { label: string; value: string; tone?: "up" | "down" }) {
  const color = tone === "up" ? "text-emerald-500" : tone === "down" ? "text-red-500" : "";
  return (
    <motion.div variants={statAnim} className="rounded-xl border border-zinc-800 p-3">
      <div className="text-xs text-zinc-500">{label}</div>
      <div className={`text-lg font-semibold tabular-nums ${color}`}>{value}</div>
    </motion.div>
  );
}

const tone = (v: string) => (Number(v) >= 0 ? "up" : "down");

export function BacktestCard({
  symbol,
  onResult,
}: {
  symbol: string;
  onResult: (r: BacktestResult | null) => void;
}) {
  const [result, setResult] = useState<BacktestResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/backtest/ema-crossover?symbol=${encodeURIComponent(symbol)}`);
      const body = (await res.json()) as BacktestResult & { error?: { message?: string } };
      if (!res.ok) throw new Error(body.error?.message ?? "Backtest failed. Please try again.");
      setResult(body);
      onResult(body);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Backtest failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <motion.section
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, delay: 0.1, ease: "easeOut" }}
      className="w-full max-w-4xl rounded-2xl border border-zinc-800 bg-zinc-950/60 p-4 text-left shadow-lg shadow-black/30"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-semibold">Backtest: EMA 20/50 crossover</h2>
          <p className="text-xs text-zinc-500">
            Long only · buy when EMA20 crosses above EMA50, sell when it crosses below · fills at
            next day&apos;s open · ₹1,00,000 capital · no brokerage/taxes yet
          </p>
        </div>
        <button
          onClick={() => void run()}
          disabled={busy}
          className="rounded-lg bg-emerald-600 px-4 py-2 font-medium on-accent hover:bg-emerald-500 disabled:opacity-60"
        >
          {busy ? "Running…" : result ? "Run again" : "Run backtest"}
        </button>
      </div>

      {error && <p className="mt-3 text-sm text-red-500">{error}</p>}

      {result && (
        <>
          <p className="mt-3 text-xs text-zinc-500">
            {result.start_day} → {result.end_day}
          </p>
          <motion.div
            key={result.end_day + result.final_equity}
            initial="hidden"
            animate="show"
            transition={{ staggerChildren: 0.05 }}
            className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4"
          >
            <Stat
              label="Total return"
              value={`${signed(result.total_return_pct)}%`}
              tone={tone(result.total_return_pct)}
            />
            <Stat label="Final value" value={rupees(result.final_equity)} />
            <Stat label="CAGR" value={`${signed(result.cagr_pct)}%`} tone={tone(result.cagr_pct)} />
            <Stat label="Max drawdown" value={`-${money(result.max_drawdown_pct)}%`} tone="down" />
            <Stat label="Win rate" value={`${money(result.win_rate_pct)}%`} />
            <Stat label="Closed trades" value={String(result.closed_trades)} />
            <Stat
              label="Buy & hold"
              value={`${signed(result.buy_hold_return_pct)}%`}
              tone={tone(result.buy_hold_return_pct)}
            />
            <Stat
              label="Strategy vs hold"
              value={`${signed(Number(result.total_return_pct) - Number(result.buy_hold_return_pct))}%`}
              tone={tone(String(Number(result.total_return_pct) - Number(result.buy_hold_return_pct)))}
            />
          </motion.div>

          <div className="mt-4 max-h-72 overflow-auto rounded-xl border border-zinc-800">
            <table className="w-full text-sm tabular-nums">
              <thead className="sticky top-0 bg-zinc-950 text-xs text-zinc-500">
                <tr>
                  <th className="p-2 text-left">Buy</th>
                  <th className="p-2 text-left">Sell</th>
                  <th className="p-2 text-right">Qty</th>
                  <th className="p-2 text-right">P&amp;L</th>
                </tr>
              </thead>
              <tbody>
                {result.trades.map((t) => (
                  <tr key={t.entry_day} className="border-t border-zinc-800">
                    <td className="p-2">
                      {t.entry_day}
                      <div className="text-xs text-zinc-500">{rupees(t.entry_price)}</div>
                    </td>
                    <td className="p-2">
                      {t.is_open ? "Open" : t.exit_day}
                      <div className="text-xs text-zinc-500">
                        {rupees(t.exit_price)}
                        {t.is_open && " (last close)"}
                      </div>
                    </td>
                    <td className="p-2 text-right">{t.qty}</td>
                    <td className={`p-2 text-right ${Number(t.pnl) >= 0 ? "text-emerald-500" : "text-red-500"}`}>
                      {rupees(t.pnl, true)}
                      <div className="text-xs">{signed(t.pnl_pct)}%</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </motion.section>
  );
}
