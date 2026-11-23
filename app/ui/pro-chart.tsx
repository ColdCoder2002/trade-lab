"use client";

import { useQuery } from "@tanstack/react-query";
import {
  AreaSeries,
  CandlestickSeries,
  createChart,
  HistogramSeries,
  LineSeries,
  type IChartApi,
  type ISeriesApi,
  type SeriesType,
} from "lightweight-charts";
import { motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";

import { money } from "../format";
import { endpoints, type Interval, type Range } from "../lib/api";
import { bollinger, ema, rsi, sma, toPoints, vwap } from "../lib/indicators";
import { DOWN, UP, baseOptions, istLabel, toOhlcv, type Ohlcv } from "./chart-theme";
import { useLiveWindow } from "./live";
import { Change, LivePrice } from "./price";

export const INTERVALS: { id: Interval; label: string; ranges: Range[]; def: Range }[] = [
  { id: "15m", label: "15m", ranges: ["1w", "1m", "3m", "6m"], def: "1m" },
  { id: "1h", label: "1h", ranges: ["1m", "3m", "6m", "1y", "all"], def: "3m" },
  { id: "2h", label: "2h", ranges: ["1m", "3m", "6m", "1y", "all"], def: "6m" },
  { id: "4h", label: "4h", ranges: ["3m", "6m", "1y", "all"], def: "1y" },
  { id: "1d", label: "1D", ranges: ["3m", "6m", "1y", "3y", "5y"], def: "1y" },
  { id: "1w", label: "1W", ranges: ["1y", "3y", "5y"], def: "5y" },
  { id: "1mo", label: "1M", ranges: ["5y"], def: "5y" },
];

const RANGE_LABEL: Record<Range, string> = {
  "1d": "1D",
  "1w": "1W",
  "1m": "1M",
  "3m": "3M",
  "6m": "6M",
  "1y": "1Y",
  "3y": "3Y",
  "5y": "5Y",
  all: "All",
};

type Study = "volume" | "ema20" | "ema50" | "sma200" | "bb" | "vwap" | "rsi";
const STUDIES: { id: Study; label: string; color: string }[] = [
  { id: "volume", label: "Volume", color: "#71717a" },
  { id: "ema20", label: "EMA 20", color: "#f59e0b" },
  { id: "ema50", label: "EMA 50", color: "#60a5fa" },
  { id: "sma200", label: "SMA 200", color: "#e879f9" },
  { id: "bb", label: "Bollinger 20", color: "#a78bfa" },
  { id: "vwap", label: "VWAP", color: "#2dd4bf" },
  { id: "rsi", label: "RSI 14", color: "#facc15" },
];
type Style = "candles" | "line" | "area";

type Props = {
  symbol: string;
  name: string;
  ltp?: string;
  change?: string;
  pct?: string;
  onClose: () => void;
};

/** Full-screen TradingView-style chart: candles, intervals, ranges, indicators. */
export function ProChart({ symbol, name, ltp, change, pct, onClose }: Props) {
  const [interval, setTf] = useState<Interval>("1d");
  const spec = INTERVALS.find((i) => i.id === interval) ?? INTERVALS[4];
  const [range, setRange] = useState<Range>(spec.def);
  const [style, setStyle] = useState<Style>("candles");
  const [studies, setStudies] = useState<Set<Study>>(new Set(["volume", "ema20", "ema50"]));
  const [menu, setMenu] = useState(false);
  const live = useLiveWindow();
  const intraday = !["1d", "1w", "1mo"].includes(interval);

  const { data, isFetching, error } = useQuery({
    queryKey: ["candles", symbol, interval, range],
    queryFn: () => endpoints.candles(symbol, interval, range),
    refetchInterval: live ? (intraday ? 30_000 : 60_000) : false,
  });
  const bars = useMemo(() => toOhlcv(data?.candles ?? []), [data]);
  const [hover, setHover] = useState<Ohlcv | null>(null);
  const legend = hover ?? bars.at(-1) ?? null;

  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const added = useRef<ISeriesApi<SeriesType>[]>([]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [onClose]);

  useEffect(() => {
    if (!box.current) return;
    const c = createChart(box.current, baseOptions(true));
    chart.current = c;
    return () => {
      c.remove();
      chart.current = null;
      added.current = [];
    };
  }, []);

  useEffect(() => {
    const c = chart.current;
    if (!c) return;
    for (const s of added.current) c.removeSeries(s);
    added.current = [];
    c.applyOptions({ timeScale: { timeVisible: intraday } });
    if (!bars.length) return;

    const times = bars.map((b) => b.time as number);
    const closes = bars.map((b) => b.close);
    const byTime = new Map(bars.map((b) => [b.time as number, b]));

    let main: ISeriesApi<SeriesType>;
    if (style === "candles") {
      main = c.addSeries(CandlestickSeries, {
        upColor: UP,
        downColor: DOWN,
        borderVisible: false,
        wickUpColor: UP,
        wickDownColor: DOWN,
      });
      main.setData(bars);
    } else {
      const S = style === "line" ? LineSeries : AreaSeries;
      main = c.addSeries(S, {
        color: "#38bdf8",
        lineColor: "#38bdf8",
        topColor: "rgba(56,189,248,0.25)",
        bottomColor: "rgba(56,189,248,0)",
        lineWidth: 2,
      });
      main.setData(bars.map((b) => ({ time: b.time, value: b.close })));
    }
    added.current.push(main);

    const line = (values: (number | null)[], color: string, width: 1 | 2 = 1, pane = 0) => {
      const s = c.addSeries(
        LineSeries,
        { color, lineWidth: width, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false },
        pane,
      );
      s.setData(toPoints(times, values).map((p) => ({ time: p.time as Ohlcv["time"], value: p.value })));
      added.current.push(s);
      return s;
    };

    if (studies.has("volume")) {
      const v = c.addSeries(HistogramSeries, { priceScaleId: "vol", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false });
      v.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
      v.setData(bars.map((b) => ({ time: b.time, value: b.volume, color: b.close >= b.open ? "rgba(34,197,94,0.35)" : "rgba(239,68,68,0.35)" })));
      added.current.push(v);
    }
    if (studies.has("ema20")) line(ema(closes, 20), "#f59e0b");
    if (studies.has("ema50")) line(ema(closes, 50), "#60a5fa");
    if (studies.has("sma200")) line(sma(closes, 200), "#e879f9");
    if (studies.has("bb")) {
      const b = bollinger(closes);
      line(b.upper, "#a78bfa");
      line(b.mid, "rgba(167,139,250,0.5)");
      line(b.lower, "#a78bfa");
    }
    if (studies.has("vwap") && intraday) line(vwap(bars), "#2dd4bf", 2);
    if (studies.has("rsi")) {
      const r = line(rsi(closes), "#facc15", 1, 1);
      r.createPriceLine({ price: 70, color: "rgba(239,68,68,0.4)", lineWidth: 1, lineStyle: 2, axisLabelVisible: false });
      r.createPriceLine({ price: 30, color: "rgba(34,197,94,0.4)", lineWidth: 1, lineStyle: 2, axisLabelVisible: false });
      c.panes()[1]?.setHeight(110);
    }

    const onMove = (p: { time?: unknown }) => setHover(p.time ? (byTime.get(Number(p.time)) ?? null) : null);
    c.subscribeCrosshairMove(onMove);
    const n = bars.length;
    const visible = intraday ? 120 : 160;
    c.timeScale().setVisibleLogicalRange({ from: Math.max(0, n - visible), to: n + 3 });
    return () => c.unsubscribeCrosshairMove(onMove);
  }, [bars, style, studies, intraday]);

  function pickInterval(id: Interval) {
    const next = INTERVALS.find((i) => i.id === id);
    if (!next) return;
    setTf(id);
    if (!next.ranges.includes(range)) setRange(next.def);
  }

  function toggle(id: Study) {
    setStudies((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  const legendUp = legend ? legend.close >= legend.open : true;

  return (
    <motion.div
      role="dialog"
      aria-label={`${symbol} advanced chart`}
      className="fixed inset-0 z-[80] flex flex-col bg-zinc-950"
      initial={{ opacity: 0, scale: 0.98 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.98 }}
      transition={{ duration: 0.2 }}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-zinc-800 px-3 py-2">
        <div className="flex items-baseline gap-2">
          <span className="font-semibold">{symbol}</span>
          <span className="hidden max-w-48 truncate text-xs text-zinc-500 sm:inline">{name}</span>
          {ltp && <LivePrice value={ltp} className="text-sm font-medium" />}
          {pct && <Change change={change} pct={pct} className="text-xs" />}
        </div>
        <div className="isolate flex items-center rounded-lg border border-zinc-800 p-0.5" role="tablist" aria-label="Interval">
          {INTERVALS.map((i) => (
            <button
              key={i.id}
              role="tab"
              aria-selected={i.id === interval}
              onClick={() => pickInterval(i.id)}
              className={`relative rounded-md px-2.5 py-1 text-xs font-medium ${i.id === interval ? "text-white" : "text-zinc-500 hover:text-zinc-200"}`}
            >
              {i.id === interval && (
                <motion.span layoutId="pro-interval" className="absolute inset-0 -z-10 rounded-md bg-zinc-800" />
              )}
              {i.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1" aria-label="Range">
          {spec.ranges.map((r) => (
            <button
              key={r}
              onClick={() => setRange(r)}
              aria-pressed={r === range}
              className={`rounded-md px-2 py-1 text-xs ${r === range ? "bg-zinc-800 text-white" : "text-zinc-500 hover:text-zinc-200"}`}
            >
              {RANGE_LABEL[r]}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1">
          {(["candles", "line", "area"] as Style[]).map((s) => (
            <button
              key={s}
              onClick={() => setStyle(s)}
              aria-pressed={s === style}
              title={s}
              className={`rounded-md px-2 py-1 text-xs capitalize ${s === style ? "bg-zinc-800 text-white" : "text-zinc-500 hover:text-zinc-200"}`}
            >
              {s}
            </button>
          ))}
        </div>
        <div className="relative">
          <button
            onClick={() => setMenu((m) => !m)}
            aria-expanded={menu}
            className="rounded-md border border-zinc-800 px-2.5 py-1 text-xs text-zinc-300 hover:border-zinc-600"
          >
            ƒx Indicators ({studies.size})
          </button>
          {menu && (
            <div className="absolute left-0 top-full z-10 mt-1 w-48 rounded-xl border border-zinc-800 bg-zinc-900 p-1 shadow-xl">
              {STUDIES.map((s) => (
                <label key={s.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-zinc-800">
                  <input type="checkbox" checked={studies.has(s.id)} onChange={() => toggle(s.id)} className="accent-emerald-500" />
                  <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
                  {s.label}
                  {s.id === "vwap" && !intraday && <span className="ml-auto text-[10px] text-zinc-500">intraday</span>}
                </label>
              ))}
            </div>
          )}
        </div>
        <button
          onClick={onClose}
          aria-label="Close chart"
          className="ml-auto grid h-8 w-8 place-items-center rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-white"
        >
          ✕
        </button>
      </div>

      <div className="relative flex-1" onClick={() => menu && setMenu(false)}>
        <div ref={box} className="absolute inset-0" />
        <div className="pointer-events-none absolute left-3 top-2 z-10 flex flex-wrap gap-x-3 text-xs tabular-nums">
          {legend && (
            <>
              <span className="text-zinc-500">{istLabel(legend.raw, intraday)}</span>
              {(["open", "high", "low", "close"] as const).map((k) => (
                <span key={k}>
                  <span className="text-zinc-500">{k[0].toUpperCase()}</span>{" "}
                  <span className={legendUp ? "text-emerald-400" : "text-red-400"}>{money(legend[k])}</span>
                </span>
              ))}
              {legend.volume > 0 && (
                <span>
                  <span className="text-zinc-500">Vol</span> {legend.volume.toLocaleString("en-IN")}
                </span>
              )}
            </>
          )}
          {isFetching && <span className="text-zinc-500">Loading…</span>}
        </div>
        {error && (
          <p className="absolute inset-0 grid place-items-center text-sm text-red-400">{(error as Error).message}</p>
        )}
      </div>
    </motion.div>
  );
}
