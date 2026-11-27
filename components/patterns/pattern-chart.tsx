"use client";

/** Daily candles with every pattern occurrence marked; a picked occurrence is zoomed to and its
 * candles are shaded. */

import { CandlestickSeries, createChart, createSeriesMarkers, type IChartApi, type ISeriesApi, type ISeriesMarkersPluginApi, type Time, type UTCTimestamp } from "lightweight-charts";
import { useEffect, useMemo, useRef } from "react";

import { useTheme } from "@/components/layout/theme";
import { baseOptions, chartTime } from "@/components/chart/chart-theme";
import type { Occurrence, PatternCandle, PatternInfo } from "@/lib/patterns/types";
import { markers } from "@/lib/patterns/view";

type Props = {
  candles: PatternCandle[];
  occurrences: Occurrence[];
  info: Map<string, PatternInfo>;
  focus: string | null;
  picked: Occurrence | null;
  onPick: (o: Occurrence | null) => void;
};

export function PatternChart({ candles, occurrences, info, focus, picked, onPick }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const series = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const marks = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const { theme } = useTheme();
  const byEnd = useMemo(() => new Map(occurrences.map((o) => [chartTime(o.end_t) as number, o])), [occurrences]);
  const pickRef = useRef(onPick);
  const byEndRef = useRef(byEnd);
  useEffect(() => {
    pickRef.current = onPick;
    byEndRef.current = byEnd;
  }, [onPick, byEnd]);

  useEffect(() => {
    if (!box.current) return;
    const c = createChart(box.current, baseOptions(false));
    c.applyOptions({ handleScroll: { vertTouchDrag: false }, rightPriceScale: { borderVisible: false }, timeScale: { borderVisible: false } });
    const s = c.addSeries(CandlestickSeries, { upColor: "#34d399", downColor: "#fb7185", borderVisible: false, wickUpColor: "#34d399", wickDownColor: "#fb7185" });
    chart.current = c;
    series.current = s;
    marks.current = createSeriesMarkers(s, []);
    c.subscribeClick((p) => {
      const o = p.time !== undefined ? byEndRef.current.get(Number(p.time)) : undefined;
      pickRef.current(o ?? null);
    });
    return () => {
      c.remove();
      chart.current = null;
      series.current = null;
      marks.current = null;
    };
  }, []);
  useEffect(() => {
    const light = theme === "light";
    chart.current?.applyOptions({
      layout: { textColor: light ? "#52525b" : "#a1a1aa" },
      grid: { vertLines: { color: light ? "rgba(0,0,0,0.05)" : "rgba(139,92,246,0.07)" }, horzLines: { color: light ? "rgba(0,0,0,0.05)" : "rgba(139,92,246,0.07)" } },
    });
  }, [theme]);

  useEffect(() => {
    const s = series.current;
    if (!s) return;
    s.setData(candles.map((k) => ({ time: chartTime(k.t), open: k.o, high: k.h, low: k.l, close: k.c })));
    const n = candles.length;
    chart.current?.timeScale().setVisibleLogicalRange({ from: Math.max(0, n - 160), to: n + 3 });
  }, [candles]);

  useEffect(() => {
    const m = markers(occurrences, info, (t) => chartTime(t) as number, focus).map((x) => ({ ...x, time: x.time as UTCTimestamp }));
    if (picked) {
      const t = chartTime(picked.end_t);
      for (const x of m) if (x.time === t) x.text = "▲ picked";
    }
    marks.current?.setMarkers(m);
  }, [occurrences, info, focus, picked]);

  useEffect(() => {
    if (!picked || !chart.current) return;
    const idx = candles.findIndex((k) => k.t >= picked.start_t);
    if (idx < 0) return;
    chart.current.timeScale().setVisibleLogicalRange({ from: Math.max(0, idx - 30), to: Math.min(candles.length + 3, idx + 40) });
  }, [picked, candles]);

  return <div ref={box} className="h-[22rem] w-full sm:h-[28rem]" aria-label="Pattern chart" />;
}
