"use client";

import { useMutation } from "@tanstack/react-query";
import { motion } from "motion/react";
import Link from "next/link";

import { endpoints } from "@/lib/api";
import { money, signed } from "@/lib/format";
import type { BacktestRequest } from "@/lib/backtest/types";

const QUICK_STRATEGY = "ema-20-50-cross";

function quickRequest(symbol: string): BacktestRequest {
  return {
    strategy_id: QUICK_STRATEGY,
    symbol,
    timeframe: "1D",
    period: "5Y",
    capital: "100000",
    sizing: { mode: "all_in", value: "100", compounding: true },
    broker: "angel_one",
    slippage_pct: "0.05",
    accuracy: "realistic",
    same_bar: "path",
    cooldown_bars: 0,
    max_hold_bars: null,
    stop_loss: null,
    target: null,
    trailing: null,
    breakeven: null,
    train_test: false,
  };
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: number }) {
  const color = tone === undefined ? "" : tone >= 0 ? "text-emerald-500" : "text-red-500";
  return (
    <div className="rounded-xl border border-zinc-800 p-3">
      <div className="text-xs text-zinc-500">{label}</div>
      <div className={`text-lg font-semibold tabular-nums ${color}`}>{value}</div>
    </div>
  );
}

/** Quick 5-year EMA 20/50 test on the stock page; the full lab is on /backtest. */
export function BacktestCard({ symbol }: { symbol: string }) {
  const run = useMutation({ mutationFn: () => endpoints.runBacktest(quickRequest(symbol)) });
  const r = run.data;
  const s = r?.summary;

  return (
    <motion.section
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, delay: 0.1, ease: "easeOut" }}
      className="w-full max-w-4xl rounded-2xl border border-zinc-800 bg-zinc-950/60 p-4 text-left shadow-lg shadow-black/30"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-semibold">Quick backtest: EMA 20/50 crossover</h2>
          <p className="text-xs text-zinc-500">5 years · ₹1,00,000 · next-day open fills · Angel One charges</p>
        </div>
        <div className="flex gap-2">
          <Link
            href={`/backtest?symbol=${encodeURIComponent(symbol)}&strategy=${QUICK_STRATEGY}`}
            className="rounded-lg border border-zinc-700 px-3 py-2 text-sm hover:bg-zinc-900"
          >
            Open in Backtest →
          </Link>
          <button
            onClick={() => run.mutate()}
            disabled={run.isPending}
            className="rounded-lg bg-emerald-600 px-4 py-2 font-medium on-accent hover:bg-emerald-500 disabled:opacity-60"
          >
            {run.isPending ? "Running…" : r ? "Run again" : "Run backtest"}
          </button>
        </div>
      </div>
      {run.error && <p className="mt-3 text-sm text-red-500">{(run.error as Error).message}</p>}
      {s && r && (
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat label="Net return" value={`${signed(s.return_pct)}%`} tone={Number(s.return_pct)} />
          <Stat label="CAGR" value={`${signed(s.cagr_pct)}%`} tone={Number(s.cagr_pct)} />
          <Stat label="Max drawdown" value={`-${money(s.max_drawdown_pct)}%`} tone={-1} />
          <Stat label="Buy & hold" value={r.buy_hold_pct ? `${signed(r.buy_hold_pct)}%` : "—"} tone={Number(r.buy_hold_pct ?? 0)} />
        </div>
      )}
    </motion.section>
  );
}
