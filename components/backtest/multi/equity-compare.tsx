"use client";

import { createChart, LineSeries, type UTCTimestamp } from "lightweight-charts";
import { useEffect, useRef } from "react";

import type { Point } from "@/lib/backtest/multi";
import { baseOptions, chartTime } from "@/components/chart/chart-theme";

/** Strictly rising times (several trades can close at once), shown as % growth. */
function toLine(points: Point[]): { time: UTCTimestamp; value: number }[] {
  const byTime = new Map<number, number>();
  for (const p of points) byTime.set(chartTime(p.t), (p.v - 1) * 100);
  return [...byTime.entries()].sort((a, b) => a[0] - b[0]).map(([time, value]) => ({ time: time as UTCTimestamp, value }));
}

/** Portfolio growth against the Nifty 50 over the same weeks. */
export function EquityCompare({ portfolio, nifty }: { portfolio: Point[]; nifty: Point[] }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!box.current) return;
    const c = createChart(box.current, baseOptions(false));
    c.applyOptions({ handleScroll: { vertTouchDrag: false } });
    const fmt = { type: "custom" as const, formatter: (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(0)}%`, minMove: 0.01 };
    const n = c.addSeries(LineSeries, { color: "#38bdf8", lineWidth: 2, lineStyle: 2, priceLineVisible: false, priceFormat: fmt, title: "Nifty 50" });
    const p = c.addSeries(LineSeries, { color: "#34d399", lineWidth: 2, priceLineVisible: false, priceFormat: fmt, title: "Portfolio" });
    const start = portfolio[0]?.t ?? 0;
    n.setData(toLine(nifty.filter((x) => x.t >= start)));
    p.setData(toLine(portfolio));
    c.timeScale().fitContent();
    return () => c.remove();
  }, [portfolio, nifty]);
  return (
    <div>
      <div className="mb-1 flex gap-4 text-[11px] text-zinc-500">
        <span className="flex items-center gap-1">
          <span className="h-0.5 w-3 bg-emerald-400" /> Portfolio
        </span>
        <span className="flex items-center gap-1">
          <span className="h-0.5 w-3 border-t-2 border-dashed border-sky-400" /> Nifty 50
        </span>
      </div>
      <div ref={box} className="h-72 w-full sm:h-80" aria-label="Portfolio against Nifty 50" />
    </div>
  );
}
