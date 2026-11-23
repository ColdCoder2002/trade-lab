"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AreaSeries,
  BaselineSeries,
  CandlestickSeries,
  createChart,
  HistogramSeries,
  LineSeries,
  LineStyle,
  LineType,
  PriceScaleMode,
  type LineWidth,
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
import type { Bar, Num } from "../lib/indicators";
import { loadDefaults, loadStudies, saveDefault, saveStudies } from "../lib/study-store";
import { defById, intervalGroup, newInstance, studyTitle, type StudyDef, type StudyInstance } from "../lib/studies";
import { tradingViewSymbol } from "../lib/tv";
import { DOWN, UP, baseOptions, istLabel, toOhlcv, type Ohlcv } from "./chart-theme";
import { useLiveWindow } from "./live";
import { Change, LivePrice } from "./price";
import { IndicatorsDialog } from "./studies/indicators-dialog";
import { StudyLegend, type LegendValue } from "./studies/study-legend";
import { StudySettings } from "./studies/study-settings";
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

const LINE_STYLE = { solid: LineStyle.Solid, dashed: LineStyle.Dashed, dotted: LineStyle.Dotted } as const;
const CLEAR = "rgba(0,0,0,0)";
const compact = new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 2 });

function fmt(v: Num | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "∅";
  return Math.abs(v) >= 100000 ? compact.format(v) : v.toFixed(2);
}

/** Histogram bar colour: up/down candle, rising/falling, or sign. */
function barUp(by: "sign" | "candle" | "rising" | undefined, vals: Num[], i: number, bar: Ohlcv): boolean {
  const v = vals[i] ?? 0;
  if (by === "candle") return bar.close >= bar.open;
  if (by === "rising") return i === 0 || vals[i - 1] === null || v >= (vals[i - 1] as number);
  return v >= 0;
}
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
  const [studies, setStudies] = useState<StudyInstance[]>(loadStudies);
  const [picker, setPicker] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [paneTops, setPaneTops] = useState<number[]>([]);
  const [tool, setTool] = useState<Tool>("none");
  const [pending, setPending] = useState<{ t: number; p: number } | null>(null);
  const live = useLiveWindow();
  const intraday = !["1d", "1w", "1mo"].includes(interval);
  const group = intervalGroup(interval);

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

  // Indicators run on real epochs (raw), not the IST-shifted chart time.
  const studyBars = useMemo<Bar[]>(
    () => bars.map((b) => ({ time: b.raw, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume })),
    [bars],
  );
  const outputs = useMemo(() => {
    const out = new Map<string, Record<string, Num[]>>();
    if (!studyBars.length) return out;
    for (const s of studies) {
      const def = defById(s.def);
      if (!def || !s.show[group]) continue;
      try {
        out.set(s.uid, def.compute(studyBars, s.inputs));
      } catch {
        // Bad inputs for this data: show nothing rather than break the chart.
      }
    }
    return out;
  }, [studyBars, studies, group]);
  // Each pane indicator that is drawn gets its own pane below the price, in list order.
  const paneOf = useMemo(() => {
    const m = new Map<string, number>();
    let n = 0;
    for (const s of studies) {
      const def = defById(s.def);
      if (def && outputs.has(s.uid)) m.set(s.uid, def.overlay ? 0 : ++n);
    }
    return m;
  }, [studies, outputs]);

  useEffect(() => saveStudies(studies), [studies]);

  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const mainRef = useRef<ISeriesApi<SeriesType> | null>(null);
  const added = useRef<ISeriesApi<SeriesType>[]>([]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || picker || editing) return;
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
  }, [onClose, tool, picker, editing]);

  // "/" opens the indicator picker here (instead of the app-wide search).
  useEffect(() => {
    const onSlash = (e: KeyboardEvent) => {
      if (e.key !== "/" || (e.target as HTMLElement | null)?.closest("input, textarea, select")) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setPicker(true);
    };
    window.addEventListener("keydown", onSlash, true);
    return () => window.removeEventListener("keydown", onSlash, true);
  }, []);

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

    for (const inst of studies) {
      const def = defById(inst.def);
      const out = outputs.get(inst.uid);
      const pane = paneOf.get(inst.uid);
      if (!def || !out || pane === undefined) continue;
      const isVol = def.id === "volume";
      const scale = isVol ? { priceScaleId: "vol" } : {};
      const levels = (def.levels ?? []).map((l) => inst.levels[l.key]);

      // Background between the outer levels (e.g. RSI 30-70), drawn first so lines sit on top.
      if (inst.band?.visible && !inst.hidden && levels.length >= 2) {
        const vals = levels.map((l) => l.value);
        const hi = Math.max(...vals);
        const lo = Math.min(...vals);
        const band = c.addSeries(
          BaselineSeries,
          {
            baseValue: { type: "price", price: lo },
            topFillColor1: inst.band.color,
            topFillColor2: inst.band.color,
            topLineColor: CLEAR,
            bottomFillColor1: CLEAR,
            bottomFillColor2: CLEAR,
            bottomLineColor: CLEAR,
            priceLineVisible: false,
            lastValueVisible: false,
            crosshairMarkerVisible: false,
          },
          pane,
        );
        band.setData(bars.map((b) => ({ time: b.time, value: hi })));
        added.current.push(band);
      }

      let anchor: ISeriesApi<SeriesType> | null = null;
      for (const pd of def.plots) {
        const st = inst.plots[pd.key];
        const vals = out[pd.key] ?? [];
        const visible = !inst.hidden && st.visible;
        let series: ISeriesApi<SeriesType>;
        if (pd.kind === "histogram") {
          series = c.addSeries(
            HistogramSeries,
            { priceLineVisible: false, lastValueVisible: false, visible, ...scale, ...(isVol ? { priceFormat: { type: "volume" as const } } : {}) },
            pane,
          );
          if (isVol) series.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
          series.setData(
            bars.map((b, i) => {
              const v = vals[i];
              if (v === null || v === undefined) return { time: b.time };
              return { time: b.time, value: v, color: barUp(pd.colorBy, vals, i, b) ? st.color : (st.color2 ?? st.color) };
            }),
          );
        } else {
          const dots = pd.kind === "dots";
          series = c.addSeries(
            LineSeries,
            {
              color: st.color,
              lineWidth: st.width as LineWidth,
              lineStyle: LINE_STYLE[st.line],
              lineType: pd.kind === "step" ? LineType.WithSteps : LineType.Simple,
              lineVisible: !dots,
              pointMarkersVisible: dots,
              ...(dots ? { pointMarkersRadius: st.width + 0.5 } : {}),
              priceLineVisible: false,
              lastValueVisible: !isVol,
              crosshairMarkerVisible: false,
              visible,
              ...scale,
            },
            pane,
          );
          // A segment takes the colour of its first point, so the last point before a gap is made
          // transparent; otherwise the chart would join across the gap (e.g. Supertrend flips).
          const ok = (v: Num | undefined): v is number => v !== null && v !== undefined && Number.isFinite(v);
          series.setData(
            bars.map((b, i) => {
              const v = vals[i];
              if (!ok(v)) return { time: b.time };
              return i + 1 < vals.length && !ok(vals[i + 1]) ? { time: b.time, value: v, color: CLEAR } : { time: b.time, value: v };
            }),
          );
        }
        added.current.push(series);
        if (visible && !anchor) anchor = series;
      }
      if (anchor) {
        for (const l of levels) {
          if (!l.visible) continue;
          anchor.createPriceLine({ price: l.value, color: l.color, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false });
        }
      }
    }
    // Price pane gets ~3x the space of each indicator pane.
    const panes = c.panes();
    panes.forEach((pn, i) => pn.setStretchFactor(i === 0 ? Math.max(3, panes.length) : 1));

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
  }, [bars, style, studies, outputs, paneOf, intraday, drawings, showDrawings]);

  // Where each pane starts, so pane legends sit at the top-left of their pane.
  useEffect(() => {
    const c = chart.current;
    const el = box.current;
    if (!c || !el) return;
    const measure = () => {
      let top = 0;
      setPaneTops(
        c.panes().map((p) => {
          const t = top;
          top += p.getHeight() + 1;
          return t;
        }),
      );
    };
    const raf = requestAnimationFrame(measure);
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    el.addEventListener("pointerup", measure);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      el.removeEventListener("pointerup", measure);
    };
  }, [paneOf, bars]);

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

  const patch = (uid: string, next: StudyInstance | null) =>
    setStudies((list) => (next ? list.map((x) => (x.uid === uid ? next : x)) : list.filter((x) => x.uid !== uid)));

  function addStudy(def: StudyDef) {
    setStudies((list) => [...list, newInstance(def, loadDefaults()[def.id])]);
  }

  /** Swap a pane indicator with its neighbour pane. */
  function movePane(uid: string, dir: -1 | 1) {
    setStudies((list) => {
      const panes = list.map((x, i) => [x, i] as const).filter(([x]) => paneOf.get(x.uid));
      const at = panes.findIndex(([x]) => x.uid === uid);
      const other = panes[at + dir];
      if (at < 0 || !other) return list;
      const next = [...list];
      [next[panes[at][1]], next[other[1]]] = [next[other[1]], next[panes[at][1]]];
      return next;
    });
  }

  const counts: Record<string, number> = {};
  for (const s of studies) counts[s.def] = (counts[s.def] ?? 0) + 1;
  const editInst = studies.find((s) => s.uid === editing);
  const editDef = editInst ? defById(editInst.def) : undefined;
  const hoverIdx = legend ? bars.indexOf(legend) : -1;

  function legendRow(inst: StudyInstance, paneIdx?: number) {
    const def = defById(inst.def);
    if (!def) return null;
    const out = outputs.get(inst.uid);
    const values: LegendValue[] = [];
    if (out && hoverIdx >= 0) {
      for (const pd of def.plots) {
        const st = inst.plots[pd.key];
        if (!st.visible) continue;
        const vals = out[pd.key] ?? [];
        const color = pd.kind === "histogram" && !barUp(pd.colorBy, vals, hoverIdx, bars[hoverIdx]) ? (st.color2 ?? st.color) : st.color;
        values.push({ color, text: fmt(vals[hoverIdx]) });
      }
    }
    const paneCount = Math.max(0, ...paneOf.values());
    return (
      <StudyLegend
        key={inst.uid}
        title={studyTitle(inst)}
        values={values}
        hidden={inst.hidden}
        note={out ? undefined : `hidden on ${spec.label}`}
        onToggle={() => patch(inst.uid, { ...inst, hidden: !inst.hidden })}
        onSettings={() => setEditing(inst.uid)}
        onRemove={() => patch(inst.uid, null)}
        onUp={paneIdx && paneIdx > 1 ? () => movePane(inst.uid, -1) : undefined}
        onDown={paneIdx && paneIdx < paneCount ? () => movePane(inst.uid, 1) : undefined}
      />
    );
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
          <button
            onClick={() => setPicker(true)}
            aria-haspopup="dialog"
            title="Indicators ( / )"
            className="flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 text-sm text-zinc-300 hover:bg-zinc-800 hover:text-white"
          >
            <span className="font-serif italic">ƒx</span> Indicators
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
            <div className="mt-1 flex flex-col gap-0.5">
              {studies.filter((x) => !paneOf.get(x.uid)).map((x) => legendRow(x))}
            </div>
          </div>
          {studies.map((x) => {
            const idx = paneOf.get(x.uid);
            if (!idx || paneTops[idx] === undefined) return null;
            return (
              <div key={x.uid} className="pointer-events-none absolute left-2 z-10" style={{ top: paneTops[idx] + 4 }}>
                {legendRow(x, idx)}
              </div>
            );
          })}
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
        {picker && <IndicatorsDialog counts={counts} onAdd={addStudy} onClose={() => setPicker(false)} />}
        {editInst && editDef && (
          <StudySettings
            key={editInst.uid}
            def={editDef}
            inst={editInst}
            onPreview={(next) => patch(editInst.uid, next)}
            onClose={() => setEditing(null)}
            onSaveDefault={saveDefault}
            onReset={() => newInstance(editDef, loadDefaults()[editDef.id], editInst.uid)}
          />
        )}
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
