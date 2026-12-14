"use client";

/** One chart in the terminal: candles, indicators, drawings and its own header and scale bar. */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createChart, createSeriesMarkers, HistogramSeries, LineStyle, PriceScaleMode, type IPriceLine, type IChartApi, type ISeriesApi, type ISeriesMarkersPluginApi, type MouseEventParams, type IRange, type SeriesType, type Time } from "lightweight-charts";
import { useEffect, useMemo, useRef, useState } from "react";

import { ChartHeader } from "@/components/chart/chart-header";
import { ChartLegend } from "@/components/chart/chart-legend";
import { DeliveryButton } from "@/components/chart/delivery-button";
import { baseOptions, istLabel, toOhlcv, type Ohlcv } from "@/components/chart/chart-theme";
import { foldTick } from "@/components/chart/live-bar";
import { DrawingSettings, DrawingToolbar } from "@/components/chart/drawings/drawing-settings";
import { DrawingEngine } from "@/components/chart/drawings/engine";
import { INTERVALS } from "@/components/chart/intervals";
import { addPriceSeries, barUp, plotStudies, type PriceStyle } from "@/components/chart/series";
import { IndicatorsDialog } from "@/components/chart/studies/indicators-dialog";
import { StudyLegend, type LegendValue } from "@/components/chart/studies/study-legend";
import { StudySettings } from "@/components/chart/studies/study-settings";
import { useChartStudies } from "@/components/chart/studies/use-chart-studies";
import { SymbolSearch } from "@/components/chart/symbol-search";
import { PatternLayer } from "@/components/chart/trading/pattern-marks";
import { TradeLines } from "@/components/chart/trading/trade-lines";
import { nextView, type ViewBefore } from "@/lib/chart-view";
import type { ChartLine } from "@/lib/fno/levels";
import { snapMarks, type TradeMark } from "@/lib/fno/marks";
import { Change, LivePrice } from "@/components/common/price";
import { TradeButtons } from "@/components/paper/ticket-provider";
import type { CellApi, GlobalDraw, Meta } from "@/components/chart/types";
import { useTheme } from "@/components/layout/theme";
import { useLiveWindow, useQuotes, useStreamWindow } from "@/hooks/live";
import { endpoints, type ApiCandle, type Interval, type Kind } from "@/lib/api";
import { align, byDay, perCandle, PREFS_KEY, readPrefs, spikes, stripColor, zones, type DeliveryPrefs } from "@/lib/delivery";
import { lastStyle, rememberStyle } from "@/lib/drawings/style-memory";
import { toolByKind, toolForShortcut } from "@/lib/drawings/tools";
import { normalize, type Drawing } from "@/lib/drawings/types";
import type { Bar, Num } from "@/lib/indicators/indicators";
import { defById, intervalGroup, newInstance, studyTitle, type StudyInstance } from "@/lib/indicators/studies";
import { loadDefaults, saveDefault } from "@/lib/indicators/study-store";


const compact = new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 2 });

function fmt(v: Num | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "∅";
  return Math.abs(v) >= 100000 ? compact.format(v) : v.toFixed(2);
}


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
  onSymbol: (symbol: string) => void;
  onPanel: () => void;
  /** Live price from ticks: moves the last candle between fetches. */
  tick?: number;
  /** Shown over the chart (e.g. the day's P&L). */
  overlay?: React.ReactNode;
  fixedSymbol?: boolean;
  headerExtra?: React.ReactNode;
  /** B / S marks of paper trades (F&O). */
  marks?: TradeMark[];
  /** Horizontal price-action levels (F&O). */
  lines?: ChartLine[];
  /** Candles given by the page (the F&O simulator): nothing is fetched and drawings stay in
   * this browser tab only. */
  candles?: ApiCandle[];
  /** Time of `tick` in epoch seconds (the simulator's clock); default: now. */
  tickAt?: number;
};

/** One chart: candles, indicators and drawings on our Angel data. */
export function ChartCell({ symbol, meta, interval, setTf, active, onActivate, compact, first, onClose, g, register, onSymbol, onPanel, tick, overlay, fixedSymbol, headerExtra, marks, lines, candles, tickAt }: CellProps) {
  const qc = useQueryClient();
  const { theme } = useTheme();
  const { tool, setTool, cursor, setCursor, magnet, setMagnet, stay, setStay, lockAll, setLockAll, hideAll, setHideAll, emoji, setEmoji } = g;
  const spec = INTERVALS.find((i) => i.id === interval) ?? INTERVALS[4];
  const range = spec.range;
  const [scale, setScale] = useState<"normal" | "log" | "pct">("normal");
  const [autoScale, setAutoScale] = useState(true);
  const [clock, setClock] = useState("");
  const [style, setStyle] = useState<PriceStyle>("candles");
  const [picker, setPicker] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [paneTops, setPaneTops] = useState<number[]>([]);
  const [symSearch, setSymSearch] = useState<string | null>(null);
  const [editTab, setEditTab] = useState<"style" | "text">("style");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drawEdit, setDrawEdit] = useState<string | null>(null);
  const [placed, setPlaced] = useState(0);
  const [hist, setHist] = useState<{ past: Drawing[][]; future: Drawing[][] }>({ past: [], future: [] });
  const live = useLiveWindow();
  const stream = useStreamWindow();
  // Name and live price: from the stock page for its own symbol, fetched for others.
  const instQ = useQuery({ queryKey: ["instrument", symbol], queryFn: () => endpoints.instrument(symbol), enabled: !meta });
  const quoteQ = useQuotes([symbol], 5000, !meta);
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
    // back on the tab after 20 s or more: fill in the candles made meanwhile at once
    staleTime: 20_000,
    refetchOnWindowFocus: true,
    enabled: !candles,
  });
  const given = !!candles;
  const drawKey = [given ? "drawings-sim" : "drawings", symbol];
  const drawingsQ = useQuery({ queryKey: drawKey, queryFn: () => (given ? Promise.resolve({ items: [] as Drawing[] }) : endpoints.drawings(symbol)) });
  const drawings = useMemo(() => (drawingsQ.data?.items ?? []).map(normalize), [drawingsQ.data]);
  const save = useMutation({
    mutationFn: async (items: Drawing[]) => {
      if (!given) await endpoints.saveDrawings(symbol, items);
    },
    onMutate: (items) => qc.setQueryData(drawKey, { items }),
  });

  const bars = useMemo(() => toOhlcv(candles ?? data?.candles ?? []), [candles, data]);

  // Delivery (NSE, daily candles of stocks): the yellow "D" in the header.
  const [dPrefs, setDPrefs] = useState<DeliveryPrefs>(() => {
    try {
      return readPrefs(localStorage.getItem(PREFS_KEY));
    } catch {
      return readPrefs(null);
    }
  });
  const changeDPrefs = (p: DeliveryPrefs) => {
    setDPrefs(p);
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(p));
    } catch {
      // Not remembered in private mode.
    }
  };
  const dAvailable = kind === "EQ" && ["1d", "1w", "1mo"].includes(interval);
  const dOn = dPrefs.on && dAvailable;
  const deliveryQ = useQuery({ queryKey: ["delivery", symbol], queryFn: () => endpoints.delivery(symbol), enabled: dOn, staleTime: 30 * 60_000 });
  const dl = useMemo(() => {
    if (!dOn || !deliveryQ.data) return null;
    return align(bars, byDay(interval === "1d" ? deliveryQ.data : perCandle(bars, deliveryQ.data)));
  }, [dOn, deliveryQ.data, bars, interval]);
  const dViews = dPrefs.views;
  const dZones = useMemo(() => (dl ? zones(bars, dl) : null), [dl, bars]);
  const [hover, setHover] = useState<Ohlcv | null>(null);
  const legend = hover ?? bars.at(-1) ?? null;

  // Indicators run on real epochs (raw), not the IST-shifted chart time.
  const studyBars = useMemo<Bar[]>(
    () => bars.map((b) => ({ time: b.raw, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume })),
    [bars],
  );
  const { studies, outputs, paneOf, counts, patch, addStudy, movePane } = useChartStudies(studyBars, group);

  const box = useRef<HTMLDivElement>(null);
  // the view before the last data change: series key, candle count, time window, at the right edge
  const view = useRef<ViewBefore & { time: IRange<Time> | null }>({ key: "", n: 0, from: null, to: null, time: null });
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
      if (!active || picker || editing || drawEdit || symSearch !== null) return;
      const typing = (e.target as HTMLElement | null)?.closest("input, textarea, select");
      // Typing a letter or digit on the chart opens symbol search (TradingView style).
      if (!typing && e.key.length === 1 && /[a-z0-9]/i.test(e.key) && !e.altKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setSymSearch(e.key.toUpperCase());
        return;
      }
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
  }, [active, onClose, tool, picker, editing, drawEdit, symSearch, selectedId, selected, lockAll, drawings, hist]);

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
    const keep = c.timeScale().getVisibleLogicalRange(); // a rebuild keeps the view
    // where the user was, by time, for the "new candle" case below
    view.current.time = c.timeScale().getVisibleRange();
    view.current.from = keep ? keep.from : null;
    view.current.to = keep ? keep.to : null;
    for (const s of added.current) c.removeSeries(s);
    added.current = [];
    mainRef.current = null;
    c.applyOptions({ timeScale: { timeVisible: intraday } });
    if (!bars.length) return;

    const byTime = new Map(bars.map((b) => [b.time as number, b]));
    const overlay = (scale: string, top: number, bottom: number, pane = 0) => {
      const h = c.addSeries(HistogramSeries, { priceScaleId: scale, priceLineVisible: false, lastValueVisible: false, base: 0 }, pane);
      h.priceScale().applyOptions({ scaleMargins: { top, bottom } });
      added.current.push(h);
      return h;
    };

    // Accumulation zones sit behind the candles.
    if (dl && dZones?.some(Boolean) && dViews.includes("spike")) {
      overlay("dl-zone", 0, 0).setData(bars.map((b, i) => (dZones[i] ? { time: b.time, value: 1, color: "rgba(245,158,11,0.10)" } : { time: b.time })));
    }

    const main = addPriceSeries(c, bars, style);
    added.current.push(main);
    mainRef.current = main;
    engine.current?.attachTo(c, main);

    added.current.push(...plotStudies(c, bars, studies, outputs, paneOf));

    let marks: ISeriesMarkersPluginApi<Time> | null = null;
    if (dl) {
      const vol = studies.find((x) => x.def === "volume" && !x.hidden);
      const volPane = vol ? paneOf.get(vol.uid) : undefined;
      if (dViews.includes("vol") && vol && volPane !== undefined) {
        // Same scale as the volume bars, so the solid part is the delivered share of each bar.
        overlay("vol", 0.82, 0, volPane).setData(
          bars.map((b, i) => {
            const d = dl[i];
            return d ? { time: b.time, value: d.qty, color: b.close >= b.open ? "rgba(34,197,94,0.85)" : "rgba(239,68,68,0.85)" } : { time: b.time };
          }),
        );
      }
      if (dViews.includes("strip")) {
        overlay("dl-strip", 0.775, 0.195).setData(
          bars.map((b, i) => {
            const color = stripColor(dl[i], b.close >= b.open);
            return color ? { time: b.time, value: 1, color } : { time: b.time };
          }),
        );
      }
      if (dViews.includes("spike")) {
        marks = createSeriesMarkers(
          main,
          spikes(bars, dl).map((sp) => ({
            time: bars[sp.i].time,
            position: "aboveBar" as const,
            shape: "circle" as const,
            color: sp.down ? "#ef4444" : "#f59e0b",
            text: `◆ ${sp.x.toFixed(1)}x`,
          })),
        );
      }
    }

    if (keep) c.timeScale().setVisibleLogicalRange(keep);

    const onMove = (p: MouseEventParams) => setHover(p.time ? (byTime.get(Number(p.time)) ?? null) : null);
    c.subscribeCrosshairMove(onMove);
    return () => {
      if (chart.current !== c) return; // the chart is gone; touching it would schedule a paint on a dead canvas
      c.unsubscribeCrosshairMove(onMove);
      try {
        marks?.detach();
      } catch {
        // The series is already gone.
      }
    };
  }, [bars, style, studies, outputs, paneOf, intraday, dl, dZones, dViews]);

  // Paper trade marks, on the series the effect above built.
  const marksKey = JSON.stringify(marks ?? []);
  useEffect(() => {
    const main = mainRef.current;
    const list: TradeMark[] = JSON.parse(marksKey);
    if (!main || !list.length || !bars.length) return;
    const time = new Map(bars.map((b) => [b.raw, b.time]));
    const placed = snapMarks(
      bars.map((b) => b.raw),
      list,
    );
    let plugin: ISeriesMarkersPluginApi<Time> | null = null;
    try {
      plugin = createSeriesMarkers(
        main,
        placed.map((m) => ({
          time: time.get(m.at) as Time,
          position: m.side === "buy" ? ("belowBar" as const) : ("aboveBar" as const),
          shape: m.side === "buy" ? ("arrowUp" as const) : ("arrowDown" as const),
          color: m.side === "buy" ? "#22c55e" : "#ef4444",
          text: m.text,
        })),
      );
    } catch {
      // The series was replaced while this ran.
    }
    const c = chart.current;
    return () => {
      if (chart.current !== c) return;
      try {
        plugin?.detach();
      } catch {
        // The series is already gone.
      }
    };
  }, [bars, style, studies, outputs, paneOf, intraday, dl, dZones, dViews, marksKey]);

  // Price-action levels as price lines on the same series.
  const linesKey = JSON.stringify(lines ?? []);
  useEffect(() => {
    const main = mainRef.current;
    const list: ChartLine[] = JSON.parse(linesKey);
    if (!main || !list.length) return;
    const made: IPriceLine[] = [];
    try {
      for (const l of list) {
        made.push(main.createPriceLine({ price: l.price, color: l.color, lineWidth: 1, lineStyle: l.dashed ? LineStyle.Dashed : LineStyle.Solid, axisLabelVisible: l.label, title: l.title }));
      }
    } catch {
      // The series was replaced while this ran.
    }
    const c = chart.current;
    return () => {
      if (chart.current !== c) return;
      for (const p of made) {
        try {
          main.removePriceLine(p);
        } catch {
          // The series is already gone.
        }
      }
    };
  }, [bars, style, studies, outputs, paneOf, intraday, dl, dZones, dViews, linesKey]);

  // Live ticks move the last candle without rebuilding the chart. Without a `tick` from the
  // page (stock and index pages), the cell's own live price does it while the market is open.
  const liveTick = tick ?? (stream && !candles && ltp ? Number(ltp) : undefined);
  const dayO = meta ? meta.open : q0?.open;
  const dayH = meta ? meta.high : q0?.high;
  const dayL = meta ? meta.low : q0?.low;
  const lastBar = useRef<Ohlcv | undefined>(undefined);
  useEffect(() => {
    lastBar.current = bars.at(-1);
  }, [bars]);
  useEffect(() => {
    const s = mainRef.current;
    if (!s || liveTick === undefined) return;
    const day = dayO && dayH && dayL ? { open: Number(dayO), high: Number(dayH), low: Number(dayL) } : undefined;
    const next = foldTick(lastBar.current, liveTick, tickAt ?? Date.now() / 1000, interval, day);
    if (!next) return;
    lastBar.current = next;
    s.update(style === "candles" ? next : { time: next.time, value: next.close });
  }, [liveTick, tickAt, interval, style, dayO, dayH, dayL]);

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

  // A new symbol or timeframe opens on the latest candles. More candles of the same series
  // (a new candle, a refetch) keep the user's view; it follows only when the last candle was
  // in sight, as on TradingView.
  useEffect(() => {
    const c = chart.current;
    if (!c || !bars.length) return;
    const n = bars.length;
    const key = `${symbol}|${interval}`;
    const move = nextView(view.current, key, n);
    const time = view.current.time;
    view.current.key = key;
    view.current.n = n;
    if (move.kind === "follow") return c.timeScale().setVisibleLogicalRange({ from: move.from, to: move.to });
    if (move.kind === "stay") {
      if (time) c.timeScale().setVisibleRange(time);
      return;
    }
    const narrow = (box.current?.clientWidth ?? 1000) < 640;
    const show = narrow ? 60 : intraday ? 120 : 160;
    c.timeScale().setVisibleLogicalRange({ from: Math.max(0, n - show), to: n + 3 });
  }, [bars, intraday, symbol, interval]);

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
      <ChartHeader
        symbol={symbol}
        kind={kind}
        interval={interval}
        delivery={kind === "EQ" ? <DeliveryButton prefs={dPrefs} onChange={changeDPrefs} available={dAvailable} /> : undefined}
        onInterval={pickInterval}
        style={style}
        onStyle={setStyle}
        compact={compact}
        first={first}
        onSymbolSearch={() => setSymSearch("")}
        onIndicators={() => setPicker(true)}
        onUndo={undo}
        onRedo={redo}
        canUndo={hist.past.length > 0}
        canRedo={hist.future.length > 0}
        railProps={railProps}
        onPanel={onPanel}
        onClose={onClose}
        fixedSymbol={fixedSymbol}
        extra={headerExtra}
      />
      <div className="flex min-h-0 flex-1">
        <div className="relative min-w-0 flex-1">
          <div ref={box} className={`absolute inset-0 ${cursorClass}`} />
          {kind === "EQ" && <TradeLines symbol={symbol} ltp={ltp} chartRef={chart} seriesRef={mainRef} drawing={!!tool} />}
          {kind === "EQ" && interval !== "5m" && <PatternLayer key={symbol} symbol={symbol} interval={interval} chartRef={chart} seriesRef={mainRef} drawing={!!tool} />}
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
          <ChartLegend
            name={name}
            label={spec.label}
            ltp={ltp}
            change={change}
            pct={pct}
            bars={bars}
            bar={legend}
            intraday={intraday}
            loading={isFetching}
            extra={dl && hoverIdx >= 0 ? deliveryLine(dl[hoverIdx], !!dZones?.[hoverIdx]) : dOn && deliveryQ.isFetching ? <p className="text-amber-300/70">Loading delivery…</p> : null}
            rows={studies.filter((x) => !paneOf.get(x.uid)).map((x) => legendRow(x))}
          />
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
          {overlay}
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
        {symSearch !== null && <SymbolSearch initial={symSearch} onPick={onSymbol} onClose={() => setSymSearch(null)} />}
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

      {/* Trade bar: price and paper Buy / Sell (moved down from the header) */}
      {kind === "EQ" && !compact && (
        <div className="flex h-10 items-center gap-2 border-t border-zinc-800 bg-zinc-950 px-3">
          <div className="flex min-w-0 items-baseline gap-2 text-xs">
            {ltp ? <LivePrice value={ltp} className="text-sm font-semibold" /> : <span className="text-zinc-500">{symbol}</span>}
            {pct && <Change change={change} pct={pct} />}
          </div>
          <span className="hidden rounded-full border border-zinc-800 px-2 text-[11px] text-zinc-500 sm:inline">Paper</span>
          <TradeButtons symbol={symbol} name={name} className="ml-auto [&>button]:h-7 [&>button]:w-20 [&>button]:py-0" />
        </div>
      )}

      {/* Bottom bar */}
      <div className="flex h-9 items-center gap-2 border-t border-zinc-800 px-3 text-xs text-zinc-400">
        {kind === "EQ" && compact && <TradeButtons symbol={symbol} name={name} size="sm" />}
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

function deliveryLine(d: { qty: number; pct: number; x: number | null } | null, zone: boolean) {
  if (!d) return <p className="text-zinc-500">📦 No delivery figure for this day</p>;
  const tone =
    d.x == null ? "bg-zinc-800 text-zinc-300" : d.x >= 2 ? "bg-amber-400/20 text-amber-300" : d.x >= 1.2 ? "bg-emerald-500/15 text-emerald-300" : "bg-zinc-800 text-zinc-300";
  return (
    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-amber-300">
      <span>
        📦 Delivered {compact.format(d.qty)} · {d.pct.toFixed(0)}%
      </span>
      {d.x != null && <span className={`rounded-full px-1.5 font-semibold ${tone}`}>{d.x.toFixed(1)}x avg</span>}
      {zone && <span className="rounded-full bg-amber-400/15 px-1.5 text-amber-300">Accumulation</span>}
    </p>
  );
}
