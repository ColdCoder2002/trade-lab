"use client";

import { useQuery } from "@tanstack/react-query";
import { CandlestickSeries, createChart, createSeriesMarkers, type SeriesMarker, type UTCTimestamp } from "lightweight-charts";
import { useEffect, useRef } from "react";

import { endpoints } from "@/lib/api";
import { CHART_INTERVAL } from "@/lib/backtest/form";
import type { BacktestResult } from "@/lib/backtest/types";
import { DOWN, UP, baseOptions, chartTime, toOhlcv } from "@/components/chart/chart-theme";
import { Skeleton } from "@/components/common/price";

/** Price candles of the tested period with every entry and exit marked. */
export function TradesChart({ r }: { r: BacktestResult }) {
  const box = useRef<HTMLDivElement>(null);
  const interval = CHART_INTERVAL[r.timeframe];
  const { data, isLoading, error } = useQuery({
    queryKey: ["candles", r.symbol, interval, "all"],
    queryFn: () => endpoints.candles(r.symbol, interval, "all"),
  });

  useEffect(() => {
    if (!box.current || !data) return;
    const bars = toOhlcv(data.candles.filter((c) => c.t >= r.start_t && c.t <= r.end_t));
    const c = createChart(box.current, baseOptions(r.product === "MIS"));
    const s = c.addSeries(CandlestickSeries, { upColor: UP, downColor: DOWN, borderVisible: false, wickUpColor: UP, wickDownColor: DOWN });
    s.setData(bars);
    const times = new Set(bars.map((b) => b.time));
    const marks: SeriesMarker<UTCTimestamp>[] = [];
    for (const t of r.trades) {
      const long = t.side === "long";
      const entry = chartTime(t.entry_t);
      if (times.has(entry))
        marks.push({ time: entry, position: long ? "belowBar" : "aboveBar", shape: long ? "arrowUp" : "arrowDown", color: long ? UP : DOWN, text: long ? "B" : "S" });
      const exit = chartTime(t.exit_t);
      if (!t.is_open && times.has(exit))
        marks.push({ time: exit, position: long ? "aboveBar" : "belowBar", shape: "circle", color: Number(t.net_pnl) >= 0 ? UP : DOWN, text: "x" });
    }
    marks.sort((a, b) => a.time - b.time);
    createSeriesMarkers(s, marks);
    c.timeScale().fitContent();
    return () => c.remove();
  }, [data, r]);

  return (
    <div className="relative h-80 w-full sm:h-96">
      <div ref={box} className="absolute inset-0" aria-label="Trades on chart" />
      {isLoading && <Skeleton className="absolute inset-0" />}
      {error && <p className="absolute inset-0 grid place-items-center text-sm text-red-400">{(error as Error).message}</p>}
    </div>
  );
}
