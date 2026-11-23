"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AreaSeries,
  CandlestickSeries,
  createChart,
  HistogramSeries,
  LineSeries,
  LineStyle,
  PriceScaleMode,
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

// Each candle size always loads all the history we keep for it.
export const INTERVALS: { id: Interval; label: string; range: Range; history: string }[] = [
  { id: "15m", label: "15m", range: "6m", history: "6 months" },
  { id: "1h", label: "1h", range: "all", history: "2 years" },
  { id: "2h", label: "2h", range: "all", history: "2 years" },
  { id: "4h", label: "4h", range: "all", history: "2 years" },
  { id: "1d", label: "1D", range: "5y", history: "5 years" },
  { id: "1w", label: "1W", range: "5y", history: "5 years" },
  { id: "1mo", label: "1M", range: "all", history: "5 years" },
];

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

/** Full-screen chart: candles, indicators and drawings on our Angel data. */
export function ProChart({ symbol, name, kind, ltp, change, pct, onClose }: Props) {
  const qc = useQueryClient();
  const { theme } = useTheme();
  const [interval, setTf] = useState<Interval>("1d");
  const spec = INTERVALS.find((i) => i.id === interval) ?? INTERVALS[4];
  const range = spec.range;
  const [scale, setScale] = useState<"normal" | "log" | "pct">("normal");
  const [autoScale, setAutoScale] = useState(true);
  const [showDrawings, setShowDrawings] = useState(true);
  const [clock, setClock] = useState("");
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

  // Create / destroy the chart.
  useEffect(() => {
    if (!box.current) return;
    const c = createChart(box.current, baseOptions(true));
    chart.current = c;
    return () => {
      c.remove();
      chart.current = null;
      mainRef.current = null;
      added.current = [];
    };
  }, []);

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
  }, [theme]);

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
    for (const d of showDrawings ? drawings : []) {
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
  }, [bars, style, studies, intraday, drawings, showDrawings]);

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
    setTf(id);
  }

  // Price scale: normal / log / percent, auto-fit on or off.
  useEffect(() => {
    const mode =
      scale === "log" ? PriceScaleMode.Logarithmic : scale === "pct" ? PriceScaleMode.Percentage : PriceScaleMode.Normal;
    chart.current?.priceScale("right").applyOptions({ mode, autoScale });
  }, [scale, autoScale, bars]);

  // IST clock in the bottom bar.
  useEffect(() => {
    const tick = () =>
      setClock(new Date().toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour12: false }));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  function pickTool(t: Tool) {
    setTool(tool === t ? "none" : t);
    setPending(null);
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
  const legendIdx = legend ? bars.indexOf(legend) : -1;
  const prevClose = legendIdx > 0 ? bars[legendIdx - 1].close : null;
  const legendChange = legend && prevClose ? legend.close - prevClose : null;
  const hint =
    tool === "hline" ? "Click on the chart to place a horizontal line" : tool === "trend" ? (pending ? "Click the second point" : "Click the first point") : "";

  const tools: { id: Tool; label: string; icon: string }[] = [
    { id: "none", label: "Cursor", icon: "M5 3l14 8-6 2-2 6z" },
    { id: "trend", label: "Trend line", icon: "M4 20L20 4M4 20h.01M20 4h.01" },
    { id: "hline", label: "Horizontal line", icon: "M3 12h18M7 12h.01M17 12h.01" },
  ];
  const toolButton = (t: (typeof tools)[number]) => (
    <button
      key={t.id}
      onClick={() => (t.id === "none" ? pickTool("none") : pickTool(t.id))}
      aria-pressed={tool === t.id}
      aria-label={t.label}
      title={t.label}
      className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg transition-colors ${
        tool === t.id ? "bg-sky-500/15 text-sky-300" : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
      }`}
    >
      <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d={t.icon} />
      </svg>
    </button>
  );
  const iconButton = (label: string, icon: string, onClick: () => void, disabled = false, active = false) => (
    <button
      key={label}
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      aria-pressed={active}
      className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg transition-colors disabled:opacity-30 ${
        active ? "text-amber-300" : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
      }`}
    >
      <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d={icon} />
      </svg>
    </button>
  );
  const editButtons = [
    iconButton("Undo last drawing", "M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3", () => save.mutate(drawings.slice(0, -1)), !drawings.length),
    iconButton("Remove all drawings", "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3", () => save.mutate([]), !drawings.length),
    iconButton(
      showDrawings ? "Hide drawings" : "Show drawings",
      showDrawings ? "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z" : "M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4M6.6 6.6C3.9 8.4 2 12 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6",
      () => setShowDrawings((v) => !v),
      !drawings.length,
      !showDrawings,
    ),
  ];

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
      {/* Top toolbar */}
      <div className="flex h-12 items-center border-b border-zinc-800">
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto px-2">
          <span className="shrink-0 px-1 text-sm font-semibold">{symbol}</span>
          <span className="mx-1 h-5 w-px shrink-0 bg-zinc-800" />
          <div className="isolate flex shrink-0 items-center" role="tablist" aria-label="Interval">
            {INTERVALS.map((i) => (
              <button
                key={i.id}
                role="tab"
                aria-selected={i.id === interval}
                title={`${i.label} candles · ${i.history}`}
                onClick={() => pickInterval(i.id)}
                className={`relative shrink-0 rounded-md px-2.5 py-1 text-xs font-medium ${i.id === interval ? "text-white" : "text-zinc-500 hover:text-zinc-200"}`}
              >
                {i.id === interval && <motion.span layoutId="pro-interval" className="absolute inset-0 -z-10 rounded-md bg-zinc-800" />}
                {i.label}
              </button>
            ))}
          </div>
          <span className="mx-1 h-5 w-px shrink-0 bg-zinc-800" />
          {(
            [
              ["candles", "Candles", "M8 4v16M6 8h4v8H6zM16 4v16M14 6h4v6h-4z"],
              ["line", "Line", "M3 17l6-6 4 4 8-8"],
              ["area", "Area", "M3 17l6-6 4 4 8-8v13H3z"],
            ] as [Style, string, string][]
          ).map(([id, label, icon]) => (
            <button
              key={id}
              onClick={() => setStyle(id)}
              aria-pressed={style === id}
              aria-label={label}
              title={label}
              className={`grid h-8 w-8 shrink-0 place-items-center rounded-md ${style === id ? "bg-zinc-800 text-white" : "text-zinc-500 hover:text-zinc-200"}`}
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
                <path d={icon} />
              </svg>
            </button>
          ))}
          <span className="mx-1 h-5 w-px shrink-0 bg-zinc-800" />
          <button onClick={() => setPanel((p) => !p)} aria-expanded={panel} className={chip(panel)}>
            ƒx Indicators ({studies.size})
          </button>
          <span className="mx-1 h-5 w-px shrink-0 bg-zinc-800 sm:hidden" />
          <div className="flex shrink-0 items-center sm:hidden">
            {tools.slice(1).map(toolButton)}
            {editButtons}
          </div>
        </div>
        <a
          href={`https://www.tradingview.com/chart/?symbol=${encodeURIComponent(tradingViewSymbol(symbol, kind))}`}
          target="_blank"
          rel="noopener noreferrer"
          title="Open this chart on tradingview.com (their data and tools)"
          className="mx-2 hidden shrink-0 rounded-lg border border-zinc-800 px-2.5 py-1 text-xs text-zinc-300 transition-colors hover:border-sky-500/60 hover:text-sky-300 sm:block"
        >
          TradingView ↗
        </a>
        <button
          onClick={onClose}
          aria-label="Close chart"
          className="mr-2 grid h-8 w-8 shrink-0 place-items-center rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-white"
        >
          ✕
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

      <div className="flex min-h-0 flex-1">
        {/* Left drawing rail (desktop / tablet) */}
        <div className="hidden w-12 shrink-0 flex-col items-center gap-1 border-r border-zinc-800 py-2 sm:flex" aria-label="Drawing tools">
          {tools.map(toolButton)}
          <span className="my-1 h-px w-6 bg-zinc-800" />
          {editButtons}
        </div>

        <div className="relative min-w-0 flex-1">
          <div ref={box} className={`absolute inset-0 ${tool !== "none" ? "cursor-crosshair" : ""}`} />
          <div className="pointer-events-none absolute left-3 top-2 z-10 text-xs tabular-nums">
            <p className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-sm text-zinc-300">{name}</span>
              <span className="text-zinc-500">· {spec.label} · NSE</span>
              {ltp && <LivePrice value={ltp} className="text-sm font-medium" />}
              {pct && <Change change={change} pct={pct} />}
            </p>
            {legend && (
              <p className="mt-0.5 flex flex-wrap gap-x-3">
                <span className="text-zinc-500">{istLabel(legend.raw, intraday)}</span>
                {(["open", "high", "low", "close"] as const).map((k) => (
                  <span key={k}>
                    <span className="text-zinc-500">{k[0].toUpperCase()}</span>{" "}
                    <span className={legendUp ? "text-emerald-400" : "text-red-400"}>{money(legend[k])}</span>
                  </span>
                ))}
                {legendChange !== null && prevClose && (
                  <span className={legendChange >= 0 ? "text-emerald-400" : "text-red-400"}>
                    {legendChange >= 0 ? "+" : ""}
                    {money(legendChange)} ({((legendChange / prevClose) * 100).toFixed(2)}%)
                  </span>
                )}
                {legend.volume > 0 && (
                  <span>
                    <span className="text-zinc-500">Vol</span> {legend.volume.toLocaleString("en-IN")}
                  </span>
                )}
              </p>
            )}
            {isFetching && <p className="text-zinc-500">Loading…</p>}
          </div>
          <button
            onClick={() => chart.current?.timeScale().scrollToRealTime()}
            aria-label="Go to latest"
            title="Go to latest"
            className="absolute bottom-10 right-20 z-10 grid h-8 w-8 place-items-center rounded-full border border-zinc-700 bg-zinc-900/90 text-zinc-300 hover:text-white"
          >
            »
          </button>
          {hint && (
            <p className="pointer-events-none absolute bottom-3 left-1/2 z-10 -translate-x-1/2 rounded-full bg-zinc-800/90 px-3 py-1 text-xs text-zinc-200">
              {hint} · Esc to cancel
            </p>
          )}
          {error && <p className="absolute inset-0 grid place-items-center text-sm text-red-400">{(error as Error).message}</p>}
        </div>
      </div>

      {/* Bottom bar */}
      <div className="flex h-9 items-center gap-2 border-t border-zinc-800 px-3 text-xs text-zinc-400">
        <span className="hidden sm:inline">{spec.label} candles · {spec.history} of history</span>
        <span className="ml-auto tabular-nums" aria-label="Time in IST">
          {clock} IST
        </span>
        <span className="h-4 w-px bg-zinc-800" />
        <button onClick={() => setScale(scale === "pct" ? "normal" : "pct")} aria-pressed={scale === "pct"} className={scale === "pct" ? "text-sky-300" : "hover:text-zinc-100"}>
          %
        </button>
        <button onClick={() => setScale(scale === "log" ? "normal" : "log")} aria-pressed={scale === "log"} className={scale === "log" ? "text-sky-300" : "hover:text-zinc-100"}>
          log
        </button>
        <button onClick={() => setAutoScale((a) => !a)} aria-pressed={autoScale} className={autoScale ? "text-sky-300" : "hover:text-zinc-100"}>
          auto
        </button>
      </div>
    </motion.div>
  );
}
