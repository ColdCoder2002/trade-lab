"use client";

import Link from "next/link";
import { useState } from "react";

import { REASON_LABEL } from "@/lib/backtest/form";
import { holdLabel, loadLast } from "@/lib/backtest/report";
import { rupees, signed } from "@/lib/format";
import type { BacktestResult } from "@/lib/backtest/types";
import { RequireLogin } from "@/components/auth/require-login";
import { TradeDetails } from "@/components/backtest/trade-table";
import { TradesChart } from "@/components/backtest/trades-chart";
import { istLabel } from "@/components/chart/chart-theme";

export function ChartView() {
  return (
    <RequireLogin>
      <Chart />
    </RequireLogin>
  );
}

function Chart() {
  const [r] = useState<BacktestResult | null>(() => loadLast());
  const [selected, setSelected] = useState<number | null>(null);
  if (!r)
    return (
      <div className="mx-auto mt-20 max-w-sm text-center text-sm text-zinc-400">
        <p>No backtest to show yet.</p>
        <Link href="/backtest" className="mt-3 inline-block text-sky-400 hover:underline">
          Run a backtest first →
        </Link>
      </div>
    );
  const intraday = r.product === "MIS";
  const t = selected !== null ? r.trades[selected] : undefined;

  return (
    // desktop: fixed to the window height so only the trade list scrolls and the chart stays put
    <div className="mx-auto flex w-full max-w-[1600px] flex-1 flex-col gap-3 px-3 py-4 lg:h-[calc(100dvh-6.5rem)] lg:flex-none lg:flex-row lg:overflow-hidden">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-lg font-semibold">
            {r.strategy.name} · {r.symbol}
          </h1>
          <span className="text-xs text-zinc-500">
            {r.timeframe} · {istLabel(r.start_t, false)} → {istLabel(r.end_t, false)} · {r.trades.length} trades · net{" "}
            <span className={Number(r.summary.return_pct) >= 0 ? "text-emerald-400" : "text-red-400"}>{signed(r.summary.return_pct)}%</span>
          </span>
        </div>
        <TradesChart r={r} selected={selected} onSelect={setSelected} className="h-[60vh] lg:h-[calc(100dvh-13rem)]" />
      </div>
      <aside className="flex w-full flex-col gap-2 lg:min-h-0 lg:w-96">
        {t && selected !== null && (
          <div className="max-h-[45%] shrink-0 overflow-y-auto overscroll-contain rounded-xl border border-zinc-800 p-2">
            <p className="mb-2 px-1 text-sm font-semibold">Trade #{selected + 1}</p>
            <TradeDetails t={t} intraday={intraday} />
          </div>
        )}
        <ul className="max-h-[50vh] overflow-y-auto overscroll-contain rounded-xl border border-zinc-800 lg:max-h-none lg:min-h-0 lg:flex-1" aria-label="Trades">
          {r.trades.map((x, i) => (
            <li key={`${x.entry_t}-${i}`}>
              <button
                type="button"
                onClick={() => setSelected(i)}
                className={`flex w-full items-center justify-between gap-2 border-b border-zinc-800/60 px-3 py-2 text-left text-xs hover:bg-zinc-900 ${
                  selected === i ? "bg-zinc-900" : ""
                }`}
              >
                <span>
                  <span className="font-medium text-zinc-200">#{i + 1}</span> {istLabel(x.entry_t, intraday)} · {holdLabel(x.days_held)}
                  <span className="block text-zinc-500">{REASON_LABEL[x.exit_reason]}</span>
                </span>
                <span className={`tabular-nums ${Number(x.net_pnl) >= 0 ? "text-emerald-400" : "text-red-400"}`}>{rupees(x.net_pnl, true)}</span>
              </button>
            </li>
          ))}
        </ul>
        <Link href="/backtest" className="text-center text-xs text-sky-400 hover:underline">
          ← Back to backtest
        </Link>
      </aside>
    </div>
  );
}
