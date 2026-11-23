"use client";

import { useQuery } from "@tanstack/react-query";
import { AreaSeries, createChart, LineStyle, type IChartApi, type ISeriesApi } from "lightweight-charts";
import { motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";

import { money } from "@/lib/format";
import { endpoints, type ApiCandle, type Interval, type Range } from "@/lib/api";
import { DOWN, UP, baseOptions, chartTime, istLabel } from "@/components/chart/chart-theme";
import { useLiveWindow } from "@/hooks/live";
import { Skeleton } from "@/components/common/price";

export const SIMPLE_RANGES: { range: Range; label: string; interval: Interval }[] = [
  { range: "1d", label: "1D", interval: "5m" },
  { range: "1w", label: "1W", interval: "15m" },
  { range: "1m", label: "1M", interval: "1h" },
  { range: "3m", label: "3M", interval: "1d" },
  { range: "6m", label: "6M", interval: "1d" },
  { range: "1y", label: "1Y", interval: "1d" },
  { range: "3y", label: "3Y", interval: "1w" },
  { range: "5y", label: "5Y", interval: "1w" },
];

type Hover = { price: number; t: number } | null;

/** Groww-style area chart with the range picker underneath. */
export function SimpleChart({
  symbol,
  prevClose,
  onExpand,
}: {
  symbol: string;
  prevClose?: string;
  onExpand: () => void;
}) {
  const [range, setRange] = useState<Range>("1d");
  const live = useLiveWindow();
  const spec = SIMPLE_RANGES.find((r) => r.range === range) ?? SIMPLE_RANGES[0];
  const { data, isLoading, error } = useQuery({
    queryKey: ["candles", symbol, spec.interval, range],
    queryFn: () => endpoints.candles(symbol, spec.interval, range),
    refetchInterval: live && (range === "1d" || range === "1w") ? 60_000 : false,
  });
  const candles: ApiCandle[] = useMemo(() => data?.candles ?? [], [data]);
  const intraday = spec.interval !== "1d" && spec.interval !== "1w";

  // Baseline: previous close for 1D, else the first close of the period.
  const base = range === "1d" && prevClose ? Number(prevClose) : Number(candles[0]?.c ?? 0);
  const last = Number(candles.at(-1)?.c ?? 0);
  const up = last >= base;
  const color = up ? UP : DOWN;

  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const series = useRef<ISeriesApi<"Area"> | null>(null);
  const [hover, setHover] = useState<Hover>(null);

  useEffect(() => {
    if (!box.current) return;
    const c = createChart(box.current, {
      ...baseOptions(true),
      rightPriceScale: { visible: false },
      leftPriceScale: { visible: false },
      grid: { vertLines: { visible: false }, horzLines: { visible: false } },
      timeScale: { visible: false, borderVisible: false },
      handleScroll: false,
      handleScale: false,
    });
    const s = c.addSeries(AreaSeries, { lineWidth: 2, priceLineVisible: false, lastValueVisible: false });
    c.subscribeCrosshairMove((p) => {
      const d = p.seriesData.get(s) as { value?: number } | undefined;
      if (!p.time || !d?.value) return setHover(null);
      setHover({ price: d.value, t: Number(p.time) - 19800 });
    });
    chart.current = c;
    series.current = s;
    return () => {
      c.remove();
      chart.current = null;
      series.current = null;
    };
  }, []);

  useEffect(() => {
    const s = series.current;
    if (!s) return;
    s.applyOptions({
      lineColor: color,
      topColor: up ? "rgba(34,197,94,0.28)" : "rgba(239,68,68,0.28)",
      bottomColor: "rgba(0,0,0,0)",
    });
    s.setData(candles.map((c) => ({ time: chartTime(c.t), value: Number(c.c) })));
    for (const l of s.priceLines()) s.removePriceLine(l);
    if (base && candles.length) {
      s.createPriceLine({
        price: base,
        color: "rgba(161,161,170,0.5)",
        lineStyle: LineStyle.Dashed,
        lineWidth: 1,
        axisLabelVisible: false,
      });
    }
    chart.current?.timeScale().fitContent();
  }, [candles, color, up, base]);

  const shown = hover?.price ?? last;
  const diff = shown - base;
  const pct = base ? (diff / base) * 100 : 0;

  return (
    <div className="w-full">
      <div className="h-6 text-sm">
        {hover && (
          <span className="tabular-nums">
            <span className="font-medium">₹{money(hover.price)}</span>{" "}
            <span className={diff >= 0 ? "text-emerald-400" : "text-red-400"}>
              ({diff >= 0 ? "+" : ""}
              {pct.toFixed(2)}%)
            </span>{" "}
            <span className="text-zinc-500">{istLabel(hover.t, intraday)}</span>
          </span>
        )}
      </div>
      <div className="relative h-64 w-full sm:h-80">
        <div ref={box} className="absolute inset-0" />
        {isLoading && <Skeleton className="absolute inset-0" />}
        {error && (
          <p className="absolute inset-0 grid place-items-center text-sm text-red-400">
            {(error as Error).message}
          </p>
        )}
        {!isLoading && !error && candles.length === 0 && (
          <p className="absolute inset-0 grid place-items-center text-sm text-zinc-500">No data for this range yet.</p>
        )}
      </div>
      <div className="mt-3 flex items-center justify-between gap-2">
        <div className="isolate flex flex-wrap gap-1" role="tablist" aria-label="Chart range">
          {SIMPLE_RANGES.map((r) => (
            <button
              key={r.range}
              role="tab"
              aria-selected={r.range === range}
              onClick={() => setRange(r.range)}
              className={`relative rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                r.range === range ? "text-white" : "text-zinc-500 hover:text-zinc-200"
              }`}
            >
              {r.range === range && (
                <motion.span
                  layoutId={`range-${symbol}`}
                  className="absolute inset-0 -z-10 rounded-full border border-zinc-600 bg-zinc-800"
                  transition={{ type: "spring", stiffness: 400, damping: 32 }}
                />
              )}
              {r.label}
            </button>
          ))}
        </div>
        <button
          onClick={onExpand}
          aria-label="Open advanced chart"
          title="Advanced chart"
          className="grid h-8 w-8 place-items-center rounded-lg border border-zinc-700 text-zinc-300 transition-colors hover:border-emerald-500/60 hover:text-emerald-300"
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>
    </div>
  );
}
