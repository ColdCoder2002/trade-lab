"use client";

/** Daily candles with every pattern occurrence marked. A picked occurrence is zoomed to, with its
 * trade drawn: entry, stop-loss and target lines and the entry / exit marks. */

import { CandlestickSeries, createChart, createSeriesMarkers, LineStyle, type IChartApi, type IPriceLine, type ISeriesApi, type ISeriesMarkersPluginApi, type SeriesMarker, type Time, type UTCTimestamp } from "lightweight-charts";
import { useEffect, useMemo, useRef } from "react";

import { useTheme } from "@/components/layout/theme";
import { baseOptions, chartTime } from "@/components/chart/chart-theme";
import type { Occurrence, PatternCandle, PatternInfo } from "@/lib/patterns/types";
import { markers, OUTCOME_SHORT } from "@/lib/patterns/view";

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
  const lines = useRef<IPriceLine[]>([]);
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
    const m: SeriesMarker<Time>[] = markers(occurrences, info, (t) => chartTime(t) as number, focus).map((x) => ({ ...x, time: x.time as UTCTimestamp }));
    const s = series.current;
    for (const l of lines.current) s?.removePriceLine(l);
    lines.current = [];
    const t = picked?.trade;
    if (picked) {
      const at = chartTime(picked.end_t);
      for (const x of m) if (x.time === at) x.text = info.get(picked.pattern)?.name ?? "picked";
    }
    if (s && t) {
      const bull = picked.side === "bull";
      const line = (price: number | null, color: string, title: string, style = LineStyle.Dashed) => {
        if (price !== null) lines.current.push(s.createPriceLine({ price, color, lineWidth: 2, lineStyle: style, axisLabelVisible: true, title }));
      };
      line(t.entry, "#e4e4e7", "Entry", LineStyle.Solid);
      line(t.stop, "#fb7185", "SL");
      line(t.target, "#34d399", "Target");
      m.push({ time: chartTime(t.entry_t) as UTCTimestamp, position: bull ? "belowBar" : "aboveBar", color: "#e4e4e7", shape: bull ? "arrowUp" : "arrowDown", text: bull ? "Buy" : "Short" });
      if (t.outcome !== "open") {
        const won = t.ret > 0;
        m.push({ time: chartTime(t.exit_t) as UTCTimestamp, position: bull === won ? "aboveBar" : "belowBar", color: won ? "#34d399" : "#fb7185", shape: "square", text: `${OUTCOME_SHORT[t.outcome] ?? t.outcome} ${t.ret > 0 ? "+" : ""}${t.ret.toFixed(1)}%` });
      }
      m.sort((a, b) => Number(a.time) - Number(b.time));
    }
    marks.current?.setMarkers(m);
  }, [occurrences, info, focus, picked]);

  useEffect(() => {
    if (!picked || !chart.current) return;
    const idx = candles.findIndex((k) => k.t >= picked.start_t);
    if (idx < 0) return;
    const exitT = picked.trade?.exit_t ?? picked.end_t;
    const end = Math.max(idx + 15, candles.findIndex((k) => k.t >= exitT));
    chart.current.timeScale().setVisibleLogicalRange({ from: Math.max(0, idx - 25), to: Math.min(candles.length + 3, end + 12) });
  }, [picked, candles]);

  return <div ref={box} className="h-[22rem] w-full sm:h-[28rem]" aria-label="Pattern chart" />;
}
