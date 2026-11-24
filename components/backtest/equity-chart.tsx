"use client";

import { BaselineSeries, createChart, LineSeries } from "lightweight-charts";
import { useEffect, useRef } from "react";

import { shortRupees } from "@/lib/format";
import type { BacktestResult } from "@/lib/backtest/types";
import { DOWN, baseOptions, chartTime } from "@/components/chart/chart-theme";

/** Equity curve on top, drawdown (% below the last peak) in a smaller pane underneath. */
export function EquityChart({ r }: { r: BacktestResult }) {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!box.current) return;
    const c = createChart(box.current, baseOptions(r.product === "MIS"));
    const equity = c.addSeries(LineSeries, {
      color: "#34d399",
      lineWidth: 2,
      priceLineVisible: false,
      priceFormat: { type: "custom", formatter: shortRupees, minMove: 1 },
    });
    const dd = c.addSeries(
      BaselineSeries,
      {
        baseValue: { type: "price", price: 0 },
        topLineColor: "rgba(0,0,0,0)",
        topFillColor1: "rgba(0,0,0,0)",
        topFillColor2: "rgba(0,0,0,0)",
        bottomLineColor: DOWN,
        bottomFillColor1: "rgba(239,68,68,0.05)",
        bottomFillColor2: "rgba(239,68,68,0.4)",
        lineWidth: 1,
        priceLineVisible: false,
        priceFormat: { type: "custom", formatter: (v: number) => `${v.toFixed(1)}%`, minMove: 0.01 },
      },
      1,
    );
    equity.setData(r.equity.map((p) => ({ time: chartTime(p.t), value: Number(p.equity) })));
    dd.setData(r.equity.map((p) => ({ time: chartTime(p.t), value: Number(p.drawdown_pct) })));
    c.panes()[1]?.setHeight(90);
    c.timeScale().fitContent();
    return () => c.remove();
  }, [r]);

  return (
    <div>
      <div className="mb-1 flex gap-4 text-[11px] text-zinc-500">
        <span className="flex items-center gap-1">
          <span className="h-0.5 w-3 bg-emerald-400" /> Equity
        </span>
        <span className="flex items-center gap-1">
          <span className="h-2 w-3 bg-red-500/40" /> Drawdown % (below)
        </span>
      </div>
      <div ref={box} className="h-80 w-full sm:h-96" aria-label="Equity and drawdown chart" />
    </div>
  );
}
