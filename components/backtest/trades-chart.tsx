"use client";

import { useQuery } from "@tanstack/react-query";
import {
  CandlestickSeries,
  createChart,
  createSeriesMarkers,
  LineSeries,
  type IChartApi,
  type ISeriesApi,
  type SeriesMarker,
  type UTCTimestamp,
} from "lightweight-charts";
import { useEffect, useRef, useState } from "react";

import { endpoints } from "@/lib/api";
import { CHART_INTERVAL } from "@/lib/backtest/form";
import type { BacktestResult } from "@/lib/backtest/types";
import { DOWN, UP, baseOptions, chartTime, toOhlcv } from "@/components/chart/chart-theme";
import { Skeleton } from "@/components/common/price";
import { PositionBoxes, type PositionBox } from "@/components/backtest/position-boxes";

type View = "positions" | "lines";

const MAX_PATHS = 300; // one small line per trade; beyond this only markers are drawn

/**
 * Price candles of the tested period. Every trade gets a buy arrow, a sell dot with its
 * result, and a line from entry to exit (green = profit, red = loss). Clicking a trade
 * on the chart selects it; selecting a trade from outside zooms to it.
 */
export function TradesChart({
  r,
  selected = null,
  onSelect,
  className = "h-80 sm:h-[28rem]",
}: {
  r: BacktestResult;
  selected?: number | null;
  onSelect?: (i: number | null) => void;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const paths = useRef<ISeriesApi<"Line">[]>([]);
  const boxes = useRef<{ prim: PositionBoxes; list: PositionBox[] } | null>(null);
  const [view, setView] = useState<View>("positions");
  const times = useRef<UTCTimestamp[]>([]);
  const pick = useRef(onSelect);
  useEffect(() => {
    pick.current = onSelect;
  }, [onSelect]);
  const interval = CHART_INTERVAL[r.timeframe];
  const { data, isLoading, error } = useQuery({
    queryKey: ["candles", r.symbol, interval, "all"],
    queryFn: () => endpoints.candles(r.symbol, interval, "all"),
  });

  useEffect(() => {
    if (!box.current || !data) return;
    const bars = toOhlcv(data.candles.filter((c) => c.t >= r.start_t && c.t <= r.end_t));
    times.current = bars.map((b) => b.time);
    const known = new Set(times.current);
    const c = createChart(box.current, baseOptions(r.product === "MIS"));
    const price = c.addSeries(CandlestickSeries, { upColor: UP, downColor: DOWN, borderVisible: false, wickUpColor: UP, wickDownColor: DOWN });
    price.setData(bars);

    const marks: SeriesMarker<UTCTimestamp>[] = [];
    paths.current = [];
    r.trades.forEach((t, i) => {
      const long = t.side === "long";
      const win = Number(t.net_pnl) >= 0;
      const entry = chartTime(t.entry_t);
      const exit = chartTime(t.exit_t);
      if (known.has(entry))
        marks.push({
          time: entry,
          position: long ? "belowBar" : "aboveBar",
          shape: long ? "arrowUp" : "arrowDown",
          color: long ? "#38bdf8" : "#f472b6",
          text: `${long ? "BUY" : "SHORT"} #${i + 1}`,
        });
      if (!t.is_open && known.has(exit))
        marks.push({
          time: exit,
          position: long ? "aboveBar" : "belowBar",
          shape: "circle",
          color: win ? UP : DOWN,
          text: `${Number(t.pnl_pct) >= 0 ? "+" : ""}${Number(t.pnl_pct).toFixed(1)}%`,
        });
      if (view === "lines" && i < MAX_PATHS && known.has(entry) && known.has(exit) && exit > entry) {
        const line = c.addSeries(LineSeries, {
          color: win ? "rgba(34,197,94,0.75)" : "rgba(239,68,68,0.75)",
          lineWidth: 2,
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
        });
        line.setData([
          { time: entry, value: Number(t.entry_price) },
          { time: exit, value: Number(t.exit_price) },
        ]);
        paths.current[i] = line;
      }
    });
    marks.sort((a, b) => a.time - b.time);
    createSeriesMarkers(price, marks);
    if (view === "positions") {
      const list: PositionBox[] = r.trades
        .filter((t) => known.has(chartTime(t.entry_t)))
        .map((t, i) => ({
          from: chartTime(t.entry_t),
          to: chartTime(t.exit_t),
          long: t.side === "long",
          entry: Number(t.entry_price),
          exit: Number(t.exit_price),
          stop: t.initial_stop === null ? null : Number(t.initial_stop),
          target: t.target === null ? null : Number(t.target),
          label: `#${i + 1} ${t.side === "long" ? "Long" : "Short"} ${Number(t.pnl_pct) >= 0 ? "+" : ""}${Number(t.pnl_pct).toFixed(1)}%`,
          win: Number(t.net_pnl) >= 0,
        }));
      const prim = new PositionBoxes();
      prim.attachTo(c, price);
      prim.set(list, null);
      boxes.current = { prim, list };
    } else {
      boxes.current = null;
    }

    c.subscribeClick((p) => {
      if (!p.time) return;
      const at = Number(p.time) - 19800; // back from the IST-shifted chart time
      const hit = r.trades.findIndex((t) => at >= t.entry_t && at <= t.exit_t);
      pick.current?.(hit >= 0 ? hit : null);
    });
    c.timeScale().fitContent();
    chart.current = c;
    return () => {
      c.remove();
      chart.current = null;
      paths.current = [];
      boxes.current = null;
    };
  }, [data, r, view]);

  useEffect(() => {
    const c = chart.current;
    if (!c) return;
    paths.current.forEach((line, i) => line?.applyOptions({ lineWidth: i === selected ? 4 : 2 }));
    if (boxes.current) boxes.current.prim.set(boxes.current.list, selected);
    if (selected === null || !r.trades[selected]) return;
    const t = r.trades[selected];
    const from = times.current.indexOf(chartTime(t.entry_t));
    const to = times.current.indexOf(chartTime(t.exit_t));
    if (from < 0) return;
    const pad = Math.max(10, Math.round(((to < 0 ? from : to) - from) * 0.6));
    c.timeScale().setVisibleLogicalRange({ from: from - pad, to: (to < 0 ? from : to) + pad });
  }, [selected, r, data, view]);

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] text-zinc-500">
        <div role="radiogroup" aria-label="Show trades as" className="flex rounded-md border border-zinc-800 p-0.5">
          {(
            [
              ["positions", "Long / Short positions"],
              ["lines", "Lines"],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={view === v}
              onClick={() => setView(v)}
              className={`rounded px-2 py-0.5 text-xs ${view === v ? "bg-zinc-800 text-zinc-100" : "text-zinc-400 hover:text-zinc-200"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <span>
          <span className="text-sky-400">▲</span> Buy (number = trade #)
        </span>
        <span>
          <span className="text-emerald-400">●</span> / <span className="text-red-400">●</span> Sell, with the trade&apos;s result
        </span>
        {view === "lines" ? (
          <span>
            <span className="text-emerald-400">—</span> / <span className="text-red-400">—</span> entry to exit
          </span>
        ) : (
          <span>
            <span className="text-emerald-400">■</span> target zone · <span className="text-red-400">■</span> stop-loss zone · dashed = exit price
          </span>
        )}
        {onSelect && <span>Tap a trade to zoom</span>}
      </div>
      <div className={`relative w-full ${className}`}>
        <div ref={box} className="absolute inset-0" aria-label="Trades on chart" />
        {isLoading && <Skeleton className="absolute inset-0" />}
        {error && <p className="absolute inset-0 grid place-items-center text-sm text-red-400">{(error as Error).message}</p>}
      </div>
    </div>
  );
}
