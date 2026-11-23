"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AreaSeries,
  CandlestickSeries,
  createChart,
  HistogramSeries,
  LineSeries,
  LineStyle,
  type IChartApi,
  type ISeriesApi,
  type MouseEventParams,
  type SeriesType,
  type Time,
} from "lightweight-charts";
import { motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";

import { money } from "../format";
import { endpoints, type DrawingItem, type Interval, type Kind, type Range } from "../lib/api";
import { bollinger, ema, rsi, sma, toPoints, vwap } from "../lib/indicators";
import { tradingViewSymbol } from "../lib/tv";
import { DOWN, UP, baseOptions, istLabel, toOhlcv, type Ohlcv } from "./chart-theme";
import { useLiveWindow } from "./live";
import { Change, LivePrice } from "./price";
import { useTheme } from "./theme";
import { TradingViewChart } from "./tradingview";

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
type Tool = "none" | "hline" | "trend";
const IST = 19800;

type Props = {
  symbol: string;
  name: string;
  kind: Kind;
  ltp?: string;
  change?: string;
  pct?: string;
  onClose: () => void;
};

function chip(active: boolean) {
  return `shrink-0 rounded-md px-2.5 py-1 text-xs ${active ? "bg-zinc-800 text-white" : "text-zinc-500 hover:text-zinc-200"}`;
}

/** Nearest bar time (chart time) for a real epoch, or null when outside the loaded bars. */
function snap(bars: Ohlcv[], epoch: number): number | null {
  if (!bars.length) return null;
  const t = epoch + IST;
  if (t < (bars[0].time as number) - 86400 * 7 || t > (bars.at(-1)!.time as number) + 86400 * 7) return null;
  let best = bars[0].time as number;
  for (const b of bars) {
    if (Math.abs((b.time as number) - t) < Math.abs(best - t)) best = b.time as number;
  }
  return best;
}

/** Full-screen chart: our candles + indicators + drawings, or TradingView's own chart. */
export function ProChart({ symbol, name, kind, ltp, change, pct, onClose }: Props) {
  const qc = useQueryClient();
  const { theme } = useTheme();
  const [engine, setEngine] = useState<"ours" | "tv">("ours");
  const [interval, setTf] = useState<Interval>("1d");
  const spec = INTERVALS.find((i) => i.id === interval) ?? INTERVALS[4];
  const [range, setRange] = useState<Range>(spec.def);
  const [style, setStyle] = useState<Style>("candles");
  const [studies, setStudies] = useState<Set<Study>>(new Set(["volume", "ema20", "ema50"]));
  const [panel, setPanel] = useState(false);
  const [tool, setTool] = useState<Tool>("none");
  const [pending, setPending] = useState<{ t: number; p: number } | null>(null);
  const live = useLiveWindow();
  const intraday = !["1d", "1w", "1mo"].includes(interval);

  const { data, isFetching, error } = useQuery({
    queryKey: ["candles", symbol, interval, range],
    queryFn: () => endpoints.candles(symbol, interval, range),
    refetchInterval: live ? (intraday ? 30_000 : 60_000) : false,
    enabled: engine === "ours",
  });
  const drawingsQ = useQuery({ queryKey: ["drawings", symbol], queryFn: () => endpoints.drawings(symbol) });
  const drawings = useMemo(() => drawingsQ.data?.items ?? [], [drawingsQ.data]);
  const save = useMutation({
    mutationFn: (items: DrawingItem[]) => endpoints.saveDrawings(symbol, items),
    onMutate: (items) => qc.setQueryData(["drawings", symbol], { items }),
  });

  const bars = useMemo(() => toOhlcv(data?.candles ?? []), [data]);
  const [hover, setHover] = useState<Ohlcv | null>(null);
  const legend = hover ?? bars.at(-1) ?? null;

  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const mainRef = useRef<ISeriesApi<SeriesType> | null>(null);
  const added = useRef<ISeriesApi<SeriesType>[]>([]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (tool !== "none") {
        setTool("none");
        setPending(null);
      } else onClose();
    };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [onClose, tool]);

  // Create / destroy the chart with the "ours" engine.
  useEffect(() => {
    if (engine !== "ours" || !box.current) return;
    const c = createChart(box.current, baseOptions(true));
    chart.current = c;
    return () => {
      c.remove();
      chart.current = null;
      mainRef.current = null;
      added.current = [];
    };
  }, [engine]);

  // Theme colours.
  useEffect(() => {
    const light = theme === "light";
    chart.current?.applyOptions({
      layout: { textColor: light ? "#52525b" : "#a1a1aa" },
      grid: {
        vertLines: { color: light ? "rgba(0,0,0,0.06)" : "rgba(63,63,70,0.25)" },
        horzLines: { color: light ? "rgba(0,0,0,0.06)" : "rgba(63,63,70,0.25)" },
      },
    });
  }, [theme, engine]);

  // Series, indicators and drawings.
  useEffect(() => {
    const c = chart.current;
    if (!c) return;
    for (const s of added.current) c.removeSeries(s);
    added.current = [];
    mainRef.current = null;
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
      main = c.addSeries(style === "line" ? LineSeries : AreaSeries, {
        color: "#38bdf8",
        lineColor: "#38bdf8",
        topColor: "rgba(56,189,248,0.25)",
        bottomColor: "rgba(56,189,248,0)",
        lineWidth: 2,
      });
      main.setData(bars.map((b) => ({ time: b.time, value: b.close })));
    }
    added.current.push(main);
    mainRef.current = main;

    const line = (values: (number | null)[], color: string, width: 1 | 2 = 1, pane = 0) => {
      const s = c.addSeries(
        LineSeries,
        { color, lineWidth: width, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false },
        pane,
      );
      s.setData(toPoints(times, values).map((p) => ({ time: p.time as Time, value: p.value })));
      added.current.push(s);
      return s;
    };

    if (studies.has("volume")) {
      const v = c.addSeries(HistogramSeries, {
        priceScaleId: "vol",
        priceFormat: { type: "volume" },
        lastValueVisible: false,
        priceLineVisible: false,
      });
      v.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
      v.setData(
        bars.map((b) => ({
          time: b.time,
          value: b.volume,
          color: b.close >= b.open ? "rgba(34,197,94,0.35)" : "rgba(239,68,68,0.35)",
        })),
      );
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
      r.createPriceLine({ price: 70, color: "rgba(239,68,68,0.4)", lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false });
      r.createPriceLine({ price: 30, color: "rgba(34,197,94,0.4)", lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false });
      c.panes()[1]?.setHeight(110);
    }

    // Saved drawings.
    for (const d of drawings) {
      if (d.kind === "hline") {
        main.createPriceLine({ price: d.price, color: d.color, lineWidth: 2, lineStyle: LineStyle.Solid, axisLabelVisible: true });
      } else {
        const a = snap(bars, d.t1);
        const b = snap(bars, d.t2);
        if (a === null || b === null || a === b) continue;
        const pts = [
          { time: a as Time, value: d.p1 },
          { time: b as Time, value: d.p2 },
        ].sort((x, y) => (x.time as number) - (y.time as number));
        const s = c.addSeries(LineSeries, {
          color: d.color,
          lineWidth: 2,
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
        });
        s.setData(pts);
        added.current.push(s);
      }
    }

    const onMove = (p: MouseEventParams) => setHover(p.time ? (byTime.get(Number(p.time)) ?? null) : null);
    c.subscribeCrosshairMove(onMove);
    return () => c.unsubscribeCrosshairMove(onMove);
  }, [bars, style, studies, intraday, drawings]);

  // Keep the visible window when only drawings change; reset it when the data changes.
  useEffect(() => {
    const c = chart.current;
    if (!c || !bars.length) return;
    const n = bars.length;
    const narrow = (box.current?.clientWidth ?? 1000) < 640;
    const show = narrow ? 60 : intraday ? 120 : 160;
    c.timeScale().setVisibleLogicalRange({ from: Math.max(0, n - show), to: n + 3 });
  }, [bars, intraday]);

  // Drawing clicks.
  useEffect(() => {
    const c = chart.current;
    if (!c || tool === "none") return;
    const onClick = (p: MouseEventParams) => {
      const main = mainRef.current;
      if (!main || !p.point || p.time === undefined) return;
      const price = main.coordinateToPrice(p.point.y);
      if (price === null || !(price > 0)) return;
      const t = Number(p.time) - IST;
      const p2 = Math.round(price * 100) / 100;
      if (tool === "hline") {
        save.mutate([...drawings, { kind: "hline", price: p2, color: "#f59e0b" }]);
        setTool("none");
      } else if (!pending) {
        setPending({ t, p: p2 });
      } else {
        save.mutate([...drawings, { kind: "trend", t1: pending.t, p1: pending.p, t2: t, p2, color: "#38bdf8" }]);
        setPending(null);
        setTool("none");
      }
    };
    c.subscribeClick(onClick);
    return () => c.unsubscribeClick(onClick);
  }, [tool, pending, drawings, save]);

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
  const hint =
    tool === "hline" ? "Click on the chart to place a horizontal line" : tool === "trend" ? (pending ? "Click the second point" : "Click the first point") : "";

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
      {/* Row 1: symbol, price, engine switch, close */}
      <div className="flex items-center gap-3 border-b border-zinc-800 px-3 py-2">
        <div className="flex min-w-0 items-baseline gap-2">
          <span className="font-semibold">{symbol}</span>
          <span className="hidden max-w-48 truncate text-xs text-zinc-500 md:inline">{name}</span>
          {ltp && <LivePrice value={ltp} className="text-sm font-medium" />}
          {pct && <Change change={change} pct={pct} className="hidden text-xs sm:inline" />}
        </div>
        <div className="isolate ml-auto flex rounded-lg border border-zinc-800 p-0.5 text-xs" role="tablist" aria-label="Chart engine">
          {(["ours", "tv"] as const).map((e) => (
            <button
              key={e}
              role="tab"
              aria-selected={engine === e}
              onClick={() => setEngine(e)}
              className={`relative rounded-md px-2.5 py-1 ${engine === e ? "text-white" : "text-zinc-500 hover:text-zinc-200"}`}
            >
              {engine === e && <motion.span layoutId="engine" className="absolute inset-0 -z-10 rounded-md bg-zinc-800" />}
              {e === "ours" ? "Trade-Lab" : "TradingView"}
            </button>
          ))}
        </div>
        <button
          onClick={onClose}
          aria-label="Close chart"
          className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-white"
        >
          ✕
        </button>
      </div>

      {engine === "ours" && (
        <>
          {/* Row 2: scrollable controls (fits phones) */}
          <div className="flex items-center gap-1 overflow-x-auto border-b border-zinc-800 px-2 py-1.5">
            <div className="isolate flex shrink-0 items-center" role="tablist" aria-label="Interval">
              {INTERVALS.map((i) => (
                <button
                  key={i.id}
                  role="tab"
                  aria-selected={i.id === interval}
                  onClick={() => pickInterval(i.id)}
                  className={`relative shrink-0 rounded-md px-2.5 py-1 text-xs font-medium ${i.id === interval ? "text-white" : "text-zinc-500 hover:text-zinc-200"}`}
                >
                  {i.id === interval && <motion.span layoutId="pro-interval" className="absolute inset-0 -z-10 rounded-md bg-zinc-800" />}
                  {i.label}
                </button>
              ))}
            </div>
            <span className="mx-1 h-4 w-px shrink-0 bg-zinc-800" />
            {spec.ranges.map((r) => (
              <button key={r} onClick={() => setRange(r)} aria-pressed={r === range} className={chip(r === range)}>
                {RANGE_LABEL[r]}
              </button>
            ))}
            <span className="mx-1 h-4 w-px shrink-0 bg-zinc-800" />
            {(["candles", "line", "area"] as Style[]).map((s) => (
              <button key={s} onClick={() => setStyle(s)} aria-pressed={s === style} className={`${chip(s === style)} capitalize`}>
                {s}
              </button>
            ))}
            <span className="mx-1 h-4 w-px shrink-0 bg-zinc-800" />
            <button onClick={() => setPanel((p) => !p)} aria-expanded={panel} className={chip(panel)}>
              ƒx Indicators ({studies.size})
            </button>
            <span className="mx-1 h-4 w-px shrink-0 bg-zinc-800" />
            <button
              onClick={() => {
                setTool(tool === "hline" ? "none" : "hline");
                setPending(null);
              }}
              aria-pressed={tool === "hline"}
              title="Horizontal line"
              className={chip(tool === "hline")}
            >
              ─ H-line
            </button>
            <button
              onClick={() => {
                setTool(tool === "trend" ? "none" : "trend");
                setPending(null);
              }}
              aria-pressed={tool === "trend"}
              title="Trend line"
              className={chip(tool === "trend")}
            >
              ╱ Trend
            </button>
            <button
              onClick={() => save.mutate(drawings.slice(0, -1))}
              disabled={!drawings.length}
              title="Undo last drawing"
              className={`${chip(false)} disabled:opacity-30`}
            >
              ↶ Undo
            </button>
            <button
              onClick={() => save.mutate([])}
              disabled={!drawings.length}
              title="Remove all drawings"
              className={`${chip(false)} disabled:opacity-30`}
            >
              Clear
            </button>
          </div>
          {panel && (
            <div className="flex flex-wrap gap-1 border-b border-zinc-800 px-2 py-2">
              {STUDIES.map((s) => (
                <label
                  key={s.id}
                  className={`flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${
                    studies.has(s.id) ? "border-zinc-600 bg-zinc-800" : "border-zinc-800 text-zinc-500"
                  }`}
                >
                  <input type="checkbox" checked={studies.has(s.id)} onChange={() => toggle(s.id)} className="sr-only" />
                  <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
                  {s.label}
                  {s.id === "vwap" && !intraday && <span className="text-[10px] text-zinc-500">(intraday)</span>}
                </label>
              ))}
            </div>
          )}
        </>
      )}

      <div className="relative flex-1">
        {engine === "ours" ? (
          <>
            <div ref={box} className={`absolute inset-0 ${tool !== "none" ? "cursor-crosshair" : ""}`} />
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
            {hint && (
              <p className="pointer-events-none absolute bottom-3 left-1/2 z-10 -translate-x-1/2 rounded-full bg-zinc-800/90 px-3 py-1 text-xs text-zinc-200">
                {hint} · Esc to cancel
              </p>
            )}
            {error && <p className="absolute inset-0 grid place-items-center text-sm text-red-400">{(error as Error).message}</p>}
          </>
        ) : (
          <TradingViewChart symbol={tradingViewSymbol(symbol, kind)} theme={theme} />
        )}
      </div>
    </motion.div>
  );
}
