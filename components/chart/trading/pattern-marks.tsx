"use client";

/** Candlestick pattern marks on the pro chart (daily candles): ▲ bullish under the candle,
 * ▼ bearish above, ● neutral. Re-attaches when the chart rebuilds its price series. */

import { useQuery } from "@tanstack/react-query";
import { createSeriesMarkers, type IChartApi, type ISeriesApi, type ISeriesMarkersPluginApi, type SeriesType, type Time, type UTCTimestamp } from "lightweight-charts";
import { useEffect, useRef, type RefObject } from "react";

import { chartTime } from "@/components/chart/chart-theme";
import { endpoints } from "@/lib/api";
import { initials, SIDE_COLOR } from "@/lib/patterns/view";

type Props = {
  symbol: string;
  seriesRef: RefObject<ISeriesApi<SeriesType> | null>;
  chartRef: RefObject<IChartApi | null>;
};

export function PatternMarks({ symbol, seriesRef }: Props) {
  const q = useQuery({ queryKey: ["pattern-marks", symbol], queryFn: () => endpoints.patternMarks(symbol), staleTime: 10 * 60_000 });
  const data = q.data;
  const dataRef = useRef(data);
  useEffect(() => {
    dataRef.current = data;
  });

  useEffect(() => {
    let plugin: ISeriesMarkersPluginApi<Time> | null = null;
    let owner: ISeriesApi<SeriesType> | null = null;
    let shown: unknown = null;
    let raf = 0;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const s = seriesRef.current;
      const d = dataRef.current;
      if (s !== owner) {
        plugin = null;
        owner = s;
        shown = null;
      }
      if (!s || !d || shown === d) return;
      plugin ??= createSeriesMarkers(s, []);
      plugin.setMarkers(
        d.map((m) => ({
          time: chartTime(m.t) as UTCTimestamp,
          position: m.side === "bull" ? ("belowBar" as const) : m.side === "bear" ? ("aboveBar" as const) : ("inBar" as const),
          color: SIDE_COLOR[m.side],
          shape: m.side === "bull" ? ("arrowUp" as const) : m.side === "bear" ? ("arrowDown" as const) : ("circle" as const),
          text: initials(m.name),
        })),
      );
      shown = d;
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      try {
        plugin?.detach();
      } catch {
        // The series is already gone.
      }
    };
  }, [seriesRef]);
  return null;
}
