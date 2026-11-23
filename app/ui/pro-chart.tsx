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
} from "lightweight-charts";
import { motion } from "motion/react";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { LAYOUTS, ObjectTree, RightStrip, WatchlistPanel, type LayoutId, type SidePanel, type TreeApi } from "./chart-side";

import { money } from "../format";
import { endpoints, type Interval, type Kind, type Range } from "../lib/api";
import { toolByKind, toolForShortcut } from "../lib/drawings/tools";
import { normalize, type CursorMode, type DrawStyle, type Drawing, type Magnet, type ToolKind } from "../lib/drawings/types";
import type { Bar, Num } from "../lib/indicators";
import { loadDefaults, loadStudies, saveDefault, saveStudies } from "../lib/study-store";
import { defById, intervalGroup, newInstance, studyTitle, type StudyDef, type StudyInstance } from "../lib/studies";
import { tradingViewSymbol } from "../lib/tv";
import { DOWN, UP, baseOptions, istLabel, toOhlcv, type Ohlcv } from "./chart-theme";
import { useLiveWindow } from "./live";
import { Change, LivePrice } from "./price";
import { DrawingRail, DrawingSheetButton, Icon } from "./drawings/drawing-rail";
import { DrawingSettings, DrawingToolbar } from "./drawings/drawing-settings";
import { DrawingEngine } from "./drawings/engine";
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

type Props = {
  symbol: string;
  name: string;
  kind: Kind;
  ltp?: string;
  change?: string;
  pct?: string;
  onClose: () => void;
};


const STYLE_KEY = "tl.chart.draw-style.v1";

/** New drawings of a kind start with the style last used for that kind (like TradingView). */
function lastStyle(kind: ToolKind): Partial<DrawStyle> {
  try {
    const all = JSON.parse(localStorage.getItem(STYLE_KEY) ?? "{}") as Record<string, Partial<DrawStyle>>;
    const s = all[kind] ?? {};
    const keys = ["color", "width", "line", "textColor", "fontSize", "extendLeft", "extendRight"] as const;
    // Only keys that were saved, so defaults are not overwritten with undefined.
    return Object.fromEntries(keys.filter((k) => s[k] !== undefined).map((k) => [k, s[k]])) as Partial<DrawStyle>;
  } catch {
    return {};
  }
}

function rememberStyle(kind: ToolKind, s: DrawStyle) {
  try {
    const all = JSON.parse(localStorage.getItem(STYLE_KEY) ?? "{}") as Record<string, Partial<DrawStyle>>;
    all[kind] = { color: s.color, width: s.width, line: s.line, textColor: s.textColor, fontSize: s.fontSize, extendLeft: s.extendLeft, extendRight: s.extendRight };
    localStorage.setItem(STYLE_KEY, JSON.stringify(all));
  } catch {
    // Not remembered in private mode.
  }
}

type GlobalDraw = {
  tool: ToolKind | null;
  setTool: (k: ToolKind | null) => void;
  cursor: CursorMode;
  setCursor: (c: CursorMode) => void;
  magnet: Magnet;
  setMagnet: (m: Magnet) => void;
  stay: boolean;
  setStay: (v: boolean) => void;
  lockAll: boolean;
  setLockAll: (v: boolean) => void;
  hideAll: boolean;
  setHideAll: (v: boolean) => void;
  emoji: string;
  setEmoji: (e: string) => void;
};

/** What the shell (left rail, object tree) can do with the active chart. */
export type CellApi = TreeApi & { count: number; removeAll: () => void; zoomOut: () => void };

type Meta = { name: string; kind: Kind; ltp?: string; change?: string; pct?: string };

type CellProps = {
  symbol: string;
  meta?: Meta;
  interval: Interval;
  setTf: (i: Interval) => void;
  active: boolean;
  onActivate: () => void;
  compact: boolean;
  first: boolean;
  onClose: () => void;
  g: GlobalDraw;
  register: (api: CellApi) => void;
};

/** One chart: candles, indicators and drawings on our Angel data. */
function ChartCell({ symbol, meta, interval, setTf, active, onActivate, compact, first, onClose, g, register }: CellProps) {
  const qc = useQueryClient();
  const { theme } = useTheme();
  const { tool, setTool, cursor, setCursor, magnet, setMagnet, stay, setStay, lockAll, setLockAll, hideAll, setHideAll, emoji, setEmoji } = g;
  const cellId = useId();
  const spec = INTERVALS.find((i) => i.id === interval) ?? INTERVALS[4];
  const range = spec.range;
  const [scale, setScale] = useState<"normal" | "log" | "pct">("normal");
  const [autoScale, setAutoScale] = useState(true);
  const [clock, setClock] = useState("");
  const [style, setStyle] = useState<Style>("candles");
  const [studies, setStudies] = useState<StudyInstance[]>(loadStudies);
  const [picker, setPicker] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [paneTops, setPaneTops] = useState<number[]>([]);
  const [editTab, setEditTab] = useState<"style" | "text">("style");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drawEdit, setDrawEdit] = useState<string | null>(null);
  const [placed, setPlaced] = useState(0);
  const [hist, setHist] = useState<{ past: Drawing[][]; future: Drawing[][] }>({ past: [], future: [] });
  const live = useLiveWindow();
  // Name and live price: from the stock page for its own symbol, fetched for others.
  const instQ = useQuery({ queryKey: ["instrument", symbol], queryFn: () => endpoints.instrument(symbol), enabled: !meta });
  const quoteQ = useQuery({
    queryKey: ["quotes", symbol],
    queryFn: () => endpoints.quotes([symbol]),
    enabled: !meta,
    refetchInterval: live ? 5000 : false,
  });
  const q0 = quoteQ.data?.quotes[0];
  const name = meta?.name ?? instQ.data?.name ?? symbol;
  const kind: Kind = meta?.kind ?? instQ.data?.kind ?? "EQ";
  const ltp = meta?.ltp ?? q0?.ltp;
  const change = meta?.change ?? q0?.change;
  const pct = meta?.pct ?? q0?.change_pct;
  const intraday = !["1d", "1w", "1mo"].includes(interval);
  const group = intervalGroup(interval);

  const { data, isFetching, error } = useQuery({
    queryKey: ["candles", symbol, interval, range],
    queryFn: () => endpoints.candles(symbol, interval, range),
    refetchInterval: live ? (intraday ? 30_000 : 60_000) : false,
  });
  const drawingsQ = useQuery({ queryKey: ["drawings", symbol], queryFn: () => endpoints.drawings(symbol) });
  const drawings = useMemo(() => (drawingsQ.data?.items ?? []).map(normalize), [drawingsQ.data]);
  const save = useMutation({
    mutationFn: (items: Drawing[]) => endpoints.saveDrawings(symbol, items),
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
  const engine = useRef<DrawingEngine | null>(null);

  // Drawing history (undo / redo) and saving.
  const commit = (next: Drawing[]) => {
    setHist((h) => ({ past: [...h.past.slice(-99), drawings], future: [] }));
    save.mutate(next);
  };
  const undo = () => {
    const prev = hist.past.at(-1);
    if (!prev) return;
    setHist({ past: hist.past.slice(0, -1), future: [...hist.future, drawings] });
    save.mutate(prev);
  };
  const redo = () => {
    const next = hist.future.at(-1);
    if (!next) return;
    setHist({ past: [...hist.past, drawings], future: hist.future.slice(0, -1) });
    save.mutate(next);
  };
  const commitRef = useRef(commit);
  const stayRef = useRef(stay);
  const setToolRef = useRef(setTool);
  useEffect(() => {
    commitRef.current = commit;
    stayRef.current = stay;
    setToolRef.current = setTool;
  });
  const selected = drawings.find((d) => d.id === selectedId) ?? null;
  const updateDrawing = (d: Drawing) => commit(drawings.map((x) => (x.id === d.id ? d : x)));
  const removeDrawing = (id: string) => {
    commit(drawings.filter((x) => x.id !== id));
    setSelectedId(null);
  };
  const zoomOut = () => {
    const ts = chart.current?.timeScale();
    const r = ts?.getVisibleLogicalRange();
    if (!ts || !r) return;
    const span = r.to - r.from;
    ts.setVisibleLogicalRange({ from: r.from - span / 2, to: r.to + span / 2 });
  };
  const drawingsRef = useRef(drawings);
  const zoomRef = useRef(zoomOut);
  useEffect(() => {
    drawingsRef.current = drawings;
    zoomRef.current = zoomOut;
  });
  useEffect(() => {
    if (!active) return;
    register({
      drawings,
      selectedId,
      count: drawings.length,
      update: (d) => commitRef.current(drawingsRef.current.map((x) => (x.id === d.id ? d : x))),
      remove: (id) => {
        commitRef.current(drawingsRef.current.filter((x) => x.id !== id));
        setSelectedId(null);
      },
      select: setSelectedId,
      removeAll: () => {
        commitRef.current([]);
        setSelectedId(null);
      },
      zoomOut: () => zoomRef.current(),
    });
  }, [active, drawings, selectedId, register]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!active || picker || editing || drawEdit) return;
      const typing = (e.target as HTMLElement | null)?.closest("input, textarea, select");
      const shortcut = typing ? null : toolForShortcut(e);
      if (shortcut) {
        e.preventDefault();
        setTool(shortcut);
        return;
      }
      if (!typing && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (!typing && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
        return;
      }
      if (!typing && (e.key === "Delete" || e.key === "Backspace") && selected && !selected.locked && !lockAll) {
        e.preventDefault();
        removeDrawing(selected.id);
        return;
      }
      if (e.key === "Enter" && tool && !typing) {
        engine.current?.finishMulti();
        return;
      }
      if (e.key !== "Escape") return;
      if (engine.current?.cancel()) return;
      if (tool) setTool(null);
      else if (selectedId) setSelectedId(null);
      else onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, onClose, tool, picker, editing, drawEdit, selectedId, selected, lockAll, drawings, hist]);

  // "/" opens the indicator picker here (instead of the app-wide search).
  useEffect(() => {
    const onSlash = (e: KeyboardEvent) => {
      if (!active || e.key !== "/" || (e.target as HTMLElement | null)?.closest("input, textarea, select")) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setPicker(true);
    };
    window.addEventListener("keydown", onSlash, true);
    return () => window.removeEventListener("keydown", onSlash, true);
  }, [active]);

  // Create / destroy the chart.
  useEffect(() => {
    if (!box.current) return;
    const c = createChart(box.current, baseOptions(true));
    chart.current = c;
    engine.current = new DrawingEngine(box.current, {
      commit: (list) => commitRef.current(list),
      select: setSelectedId,
      progress: setPlaced,
      toolDone: () => !stayRef.current && setToolRef.current(null),
      created: (d) => {
        setEditTab("text");
        setDrawEdit(d.id);
      },
    });
    return () => {
      engine.current?.destroy();
      engine.current = null;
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
    engine.current?.attachTo(c, main);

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

    const onMove = (p: MouseEventParams) => setHover(p.time ? (byTime.get(Number(p.time)) ?? null) : null);
    c.subscribeCrosshairMove(onMove);
    return () => c.unsubscribeCrosshairMove(onMove);
  }, [bars, style, studies, outputs, paneOf, intraday]);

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

  // Drawing engine: data, settings and theme.
  useEffect(() => {
    engine.current?.setBars({
      times: studyBars.map((b) => b.time),
      open: studyBars.map((b) => b.open),
      high: studyBars.map((b) => b.high),
      low: studyBars.map((b) => b.low),
      close: studyBars.map((b) => b.close),
      volume: studyBars.map((b) => b.volume),
    });
  }, [studyBars]);
  useEffect(() => {
    const e = engine.current;
    if (!e) return;
    e.fmtTime = (t) => istLabel(t, intraday);
    e.styleFor = (k) => (k === "emoji" ? { ...lastStyle(k), text: emoji } : lastStyle(k));
    e.set({ drawings, tool, cursor, magnet, lockAll, hideAll, group, selected: selectedId, bg: theme === "light" ? "#ffffff" : "#09090b" });
  }, [drawings, tool, cursor, magnet, lockAll, hideAll, group, selectedId, theme, intraday, emoji]);
  // Dot / arrow / eraser cursors hide the crosshair lines.
  useEffect(() => {
    const visible = cursor === "cross" || !!tool;
    chart.current?.applyOptions({
      crosshair: { vertLine: { visible, labelVisible: true }, horzLine: { visible, labelVisible: true } },
    });
  }, [cursor, tool]);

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
  const toolDef = tool ? toolByKind(tool) : null;
  const hint = toolDef
    ? toolDef.clicks === "free"
      ? `${toolDef.label}: press and drag to draw`
      : toolDef.clicks === "multi"
        ? placed === 0
          ? `${toolDef.label}: click to add points`
          : "Click to add points · double-click or Enter to finish"
        : placed === 0
          ? toolDef.clicks === 1
            ? `${toolDef.label}: click to place`
            : `${toolDef.label}: click the first point`
          : "Click the next point"
    : cursor === "eraser"
      ? "Eraser: click a drawing to remove it"
      : "";
  const railProps = {
    tool,
    setTool,
    cursor,
    setCursor,
    magnet,
    setMagnet,
    stay,
    setStay,
    lockAll,
    setLockAll,
    hideAll,
    setHideAll,
    onRemoveAll: () => {
      commit([]);
      setSelectedId(null);
    },
    onZoomOut: zoomOut,
    emoji,
    setEmoji,
    count: drawings.length,
  };
  const histButton = (label: string, d: string, onClick: () => void, disabled: boolean) => (
    <button
      key={label}
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-30"
    >
      <Icon d={d} className="h-5 w-5" />
    </button>
  );
  const historyButtons = [
    histButton("Undo", "M10 17L5 12l5-5M5 12h12a5 5 0 0 1 0 10h-3", undo, !hist.past.length),
    histButton("Redo", "M18 17l5-5-5-5M23 12H11a5 5 0 0 0 0 10h3", redo, !hist.future.length),
  ];
  const cursorClass = tool
    ? "cursor-crosshair"
    : cursor === "arrow"
      ? "[&_*]:!cursor-default"
      : cursor === "dot"
        ? "[&_canvas]:![cursor:radial-gradient(circle,#888_2px,transparent_2.5px)]"
        : cursor === "eraser"
          ? "[&_*]:!cursor-cell"
          : "";

  return (
    <div
      onPointerDownCapture={onActivate}
      aria-label={`${symbol} chart`}
      className={`relative flex min-h-0 min-w-0 flex-col bg-zinc-950 ${compact && active ? "outline outline-1 -outline-offset-1 outline-sky-500/70" : ""}`}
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
                {i.id === interval && <motion.span layoutId={`${cellId}-interval`} className="absolute inset-0 -z-10 rounded-md bg-zinc-800" />}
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
          <span className="mx-1 h-5 w-px shrink-0 bg-zinc-800" />
          {historyButtons}
          <DrawingSheetButton {...railProps} />
        </div>
        {!compact && <a
          href={`https://www.tradingview.com/chart/?symbol=${encodeURIComponent(tradingViewSymbol(symbol, kind))}`}
          target="_blank"
          rel="noopener noreferrer"
          title="Open this chart on tradingview.com (their data and tools)"
          className="mx-2 hidden shrink-0 rounded-lg border border-zinc-800 px-2.5 py-1 text-xs text-zinc-300 transition-colors hover:border-sky-500/60 hover:text-sky-300 sm:block"
        >
          TradingView ↗
        </a>}
        {first && (
          <button
            onClick={onClose}
            aria-label="Close chart"
            className="mr-2 grid h-8 w-8 shrink-0 place-items-center rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-white"
          >
            ✕
          </button>
        )}
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="relative min-w-0 flex-1">
          <div ref={box} className={`absolute inset-0 ${cursorClass}`} />
          {selected && !drawEdit && (
            <DrawingToolbar
              key={selected.id}
              d={selected}
              onStyle={(st) => {
                const next = { ...selected, style: { ...selected.style, ...st } };
                rememberStyle(next.kind, next.style);
                updateDrawing(next);
              }}
              onSettings={() => {
                setEditTab("style");
                setDrawEdit(selected.id);
              }}
              onLock={() => updateDrawing({ ...selected, locked: !selected.locked })}
              onRemove={() => removeDrawing(selected.id)}
            />
          )}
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
        {drawEdit && selected && selected.id === drawEdit && (
          <DrawingSettings
            d={selected}
            initialTab={editTab}
            onPreview={(d) => engine.current?.set({ drawings: drawings.map((x) => (x.id === d.id ? d : x)) })}
            onOk={(d) => {
              rememberStyle(d.kind, d.style);
              updateDrawing(d);
              setDrawEdit(null);
            }}
            onCancel={() => {
              engine.current?.set({ drawings });
              setDrawEdit(null);
            }}
          />
        )}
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
    </div>
  );
}

const LAYOUT_KEY = "tl.chart.layout.v1";

/** Full-screen chart terminal: drawing rail, one to four charts, watchlist / object tree panels. */
export function ProChart({ symbol, name, kind, ltp, change, pct, onClose }: Props) {
  const [tool, setTool] = useState<ToolKind | null>(null);
  const [cursor, setCursor] = useState<CursorMode>("cross");
  const [magnet, setMagnet] = useState<Magnet>("off");
  const [stay, setStay] = useState(false);
  const [lockAll, setLockAll] = useState(false);
  const [hideAll, setHideAll] = useState(false);
  const [emoji, setEmoji] = useState("😀");
  const [layout, setLayoutState] = useState<LayoutId>(() => {
    try {
      const v = localStorage.getItem(LAYOUT_KEY);
      return v && v in LAYOUTS ? (v as LayoutId) : "1";
    } catch {
      return "1";
    }
  });
  const [cells, setCells] = useState<{ symbol: string; interval: Interval }[]>([{ symbol, interval: "1d" }]);
  const [active, setActive] = useState(0);
  const [panel, setPanel] = useState<SidePanel>(null);
  const [api, setApi] = useState<CellApi | null>(null);
  const n = LAYOUTS[layout].n;
  const shown = Array.from({ length: n }, (_, i) => cells[i] ?? cells[0]);
  const activeIdx = Math.min(active, n - 1);

  useEffect(() => {
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, []);

  const setLayout = (l: LayoutId) => {
    setLayoutState(l);
    try {
      localStorage.setItem(LAYOUT_KEY, l);
    } catch {
      // Not remembered in private mode.
    }
  };
  const patchCell = (i: number, p: Partial<{ symbol: string; interval: Interval }>) =>
    setCells((prev) => {
      const next = Array.from({ length: Math.max(prev.length, n) }, (_, k) => prev[k] ?? prev[0]);
      next[i] = { ...next[i], ...p };
      return next;
    });

  const g: GlobalDraw = { tool, setTool, cursor, setCursor, magnet, setMagnet, stay, setStay, lockAll, setLockAll, hideAll, setHideAll, emoji, setEmoji };
  const railProps = { ...g, onRemoveAll: () => api?.removeAll(), onZoomOut: () => api?.zoomOut(), count: api?.count ?? 0 };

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
      <div className="flex min-h-0 flex-1">
        <DrawingRail {...railProps} />
        <div className={`grid min-h-0 min-w-0 flex-1 gap-px bg-zinc-800 ${LAYOUTS[layout].grid}`}>
          {shown.map((c, i) => (
            <ChartCell
              key={`${i}:${c.symbol}`}
              symbol={c.symbol}
              meta={c.symbol === symbol ? { name, kind, ltp, change, pct } : undefined}
              interval={c.interval}
              setTf={(iv) => patchCell(i, { interval: iv })}
              active={i === activeIdx}
              onActivate={() => setActive(i)}
              compact={n > 1}
              first={i === 0}
              onClose={onClose}
              g={g}
              register={setApi}
            />
          ))}
        </div>
        {panel && (
          <aside className="hidden w-72 shrink-0 border-l border-zinc-800 lg:block">
            {panel === "watchlist" ? <WatchlistPanel active={shown[activeIdx].symbol} onPick={(s) => patchCell(activeIdx, { symbol: s })} /> : <ObjectTree api={api} />}
          </aside>
        )}
        <RightStrip panel={panel} setPanel={setPanel} layout={layout} setLayout={setLayout} />
      </div>
    </motion.div>
  );
}
