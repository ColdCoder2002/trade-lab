"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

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
  const details = useRef<HTMLElement>(null);
  useEffect(() => {
    // phones: the details open above the list, so bring them into view
    if (selected !== null && window.innerWidth < 1024) details.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [selected]);
  if (!r)
    return (
      <div className="mx-auto mt-20 max-w-sm text-center text-sm text-zinc-400">
        <p>No backtest to show yet.</p>
        <Link href="/backtest" className="tap mt-3 inline-block text-sky-400 hover:underline">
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
          <section ref={details} aria-label={`Trade ${selected + 1} details`} className="flex scroll-mt-28 flex-col rounded-xl border border-zinc-800 lg:min-h-0 lg:flex-1">
            <div className="flex items-center justify-between gap-2 border-b border-zinc-800 px-3 py-2">
              <button type="button" onClick={() => setSelected(null)} className="text-xs text-sky-400 hover:underline">
                ← All trades
              </button>
              <span className="text-sm font-semibold">
                Trade #{selected + 1} <span className="font-normal text-zinc-500">of {r.trades.length}</span>
              </span>
              <span className="flex gap-1">
                <button type="button" aria-label="Previous trade" disabled={selected === 0} onClick={() => setSelected(selected - 1)} className="rounded-md border border-zinc-800 px-2 py-0.5 text-sm hover:bg-zinc-900 disabled:opacity-40">
                  ‹
                </button>
                <button
                  type="button"
                  aria-label="Next trade"
                  disabled={selected === r.trades.length - 1}
                  onClick={() => setSelected(selected + 1)}
                  className="rounded-md border border-zinc-800 px-2 py-0.5 text-sm hover:bg-zinc-900 disabled:opacity-40"
                >
                  ›
                </button>
              </span>
            </div>
            <div className="p-2 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:overscroll-contain" data-testid="trade-details-scroll">
              <TradeDetails t={t} intraday={intraday} stacked />
            </div>
          </section>
        )}
        <ul
          className={`max-h-[50vh] overflow-y-auto overscroll-contain rounded-xl border border-zinc-800 lg:max-h-none lg:min-h-0 lg:flex-1 ${t ? "lg:hidden" : ""}`}
          aria-label="Trades"
        >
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
