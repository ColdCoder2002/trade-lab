"use client";

import { useQuery } from "@tanstack/react-query";
import { CandlestickSeries, createChart, createSeriesMarkers, type SeriesMarker, type UTCTimestamp } from "lightweight-charts";
import { useEffect, useRef } from "react";

import { endpoints } from "@/lib/api";
import { signalMarks } from "@/lib/board/markers";
import type { BoardHit, BoardSide } from "@/lib/board/types";
import { DOWN, UP, baseOptions, toOhlcv } from "@/components/chart/chart-theme";
import { Skeleton } from "@/components/common/price";

const istDay = (t: number) => new Date((t + 19800) * 1000).toISOString().slice(0, 10);

/** Six months of daily candles with a marker where each board signal started. */
export function MiniChart({ symbol, day, hits, side }: { symbol: string; day: string; hits: BoardHit[]; side: BoardSide }) {
  const box = useRef<HTMLDivElement>(null);
  const { data, isLoading, error } = useQuery({ queryKey: ["candles", symbol, "1d", "6m"], queryFn: () => endpoints.candles(symbol, "1d", "6m") });

  useEffect(() => {
    if (!box.current || !data) return;
    const bars = toOhlcv(data.candles);
    const c = createChart(box.current, baseOptions(false));
    c.applyOptions({ handleScroll: { vertTouchDrag: false } });
    const s = c.addSeries(CandlestickSeries, { upColor: UP, downColor: DOWN, borderVisible: false, wickUpColor: UP, wickDownColor: DOWN });
    s.setData(bars);
    const marks = signalMarks(data.candles.map((x) => istDay(x.t)), day, hits);
    const bull = side === "bull";
    createSeriesMarkers(
      s,
      marks.map(
        (m): SeriesMarker<UTCTimestamp> => ({
          time: bars[m.index].time,
          position: bull ? "belowBar" : "aboveBar",
          shape: bull ? "arrowUp" : "arrowDown",
          color: bull ? "#34d399" : "#f87171",
          text: m.names.length === 1 ? m.names[0] : `${m.names.length} signals`,
        }),
      ),
    );
    c.timeScale().fitContent();
    return () => c.remove();
  }, [data, day, hits, side]);

  return (
    <div className="relative h-56 w-full overflow-hidden rounded-lg border border-zinc-800/70 sm:h-64">
      <div ref={box} className="absolute inset-0" aria-label={`${symbol} chart with signals`} />
      {isLoading && <Skeleton className="absolute inset-0" />}
      {error && <p className="absolute inset-0 grid place-items-center text-xs text-red-400">{(error as Error).message}</p>}
    </div>
  );
}
