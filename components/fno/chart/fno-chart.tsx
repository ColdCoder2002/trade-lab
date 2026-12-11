"use client";

/** The F&O 5m chart. Kept as one self-contained component (data in, picture out) so the
 * chart UI can be replaced later without touching the page around it. */

import {
  CandlestickSeries,
  ColorType,
  createChart,
  createSeriesMarkers,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from "lightweight-charts";
import { useCallback, useEffect, useRef, useState } from "react";

import { useTheme } from "@/components/layout/theme";
import { compact, f0, f2, type Bar } from "@/lib/fno/live";
import { snapMarks, type PriceLevel, type TradeMark } from "@/lib/fno/marks";

const IST = 19800;
const UP = "#22c55e";
const DN = "#ef4444";
const CE = "#ff7a59";
const PE = "#19c3a0";

const ct = (t: number) => (t + IST) as UTCTimestamp;
const LEVEL = { entry: "#a1a1aa", stop: DN, target: UP } as const;

export type StrikeOi = { strike: number; ce: number; pe: number };
export type LowerLine = { label: string; points: { t: number; v: number }[]; digits: number };

function hhmm(t: number): string {
  const d = new Date((t + IST) * 1000);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

export function FnoChart({
  bars,
  name,
  digits,
  strikes,
  support,
  resistance,
  lower,
  compactLegend = false,
  tf = "5m",
  asLine = false,
  marks,
  levels,
}: {
  bars: Bar[];
  name: string;
  digits: 0 | 2;
  /** OI at each strike, drawn as thin bars next to the price axis (index chart). */
  strikes?: StrikeOi[] | null;
  support?: number | null;
  resistance?: number | null;
  /** A line in a small pane under the candles (OI / IV / delta / theta of an option). */
  lower?: LowerLine | null;
  compactLegend?: boolean;
  /** Candle length shown in the legend. */
  tf?: string;
  /** Draw the close as a line instead of candles. */
  asLine?: boolean;
  /** B / S marks of paper fills on this option. */
  marks?: TradeMark[];
  /** Entry / stop / target of an open paper position. */
  levels?: PriceLevel[];
}) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const candles = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volume = useRef<ISeriesApi<"Histogram"> | null>(null);
  const line = useRef<ISeriesApi<"Line"> | null>(null);
  const closeLine = useRef<ISeriesApi<"Line"> | null>(null);
  const shape = useRef({ first: 0, len: 0, last: 0 });
  const [hover, setHover] = useState<number | null>(null);
  const [pos, setPos] = useState<Placed[]>([]);
  const [gen, setGen] = useState(0); // bumps when the chart is created again
  const { theme } = useTheme();
  useEffect(() => {
    const light = theme === "light";
    const edge = light ? "#d4d4d8" : "#27272a";
    chart.current?.applyOptions({
      layout: { textColor: light ? "#52525b" : "#71717a", panes: { separatorColor: edge } },
      grid: { vertLines: { color: light ? "#f4f4f5" : "#18181b" }, horzLines: { color: light ? "#f4f4f5" : "#18181b" } },
      rightPriceScale: { borderColor: edge },
      timeScale: { borderColor: edge },
    });
  }, [theme, gen]);
  const strikesRef = useRef(strikes);
  const hasLower = !!lower;

  // where each strike sits on the price axis (for the OI bars and strike lines)
  const measure = useCallback(() => {
    const s = candles.current;
    const ks = strikesRef.current;
    if (!s || !ks) return setPos([]);
    setPos(
      ks.flatMap((k) => {
        const y = s.priceToCoordinate(k.strike);
        return y === null || y < 14 ? [] : [{ ...k, y }];
      }),
    );
  }, []);

  useEffect(() => {
    if (!box.current) return;
    const c = createChart(box.current, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: "#71717a",
        fontFamily: "var(--font-fno-mono), ui-monospace, monospace",
        fontSize: 10,
        attributionLogo: false,
        panes: { separatorColor: "#27272a" },
      },
      grid: { vertLines: { color: "#18181b" }, horzLines: { color: "#18181b" } },
      rightPriceScale: { borderColor: "#27272a", scaleMargins: { top: 0.18, bottom: 0.14 } },
      timeScale: { borderColor: "#27272a", timeVisible: true, secondsVisible: false, rightOffset: 4 },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: "rgba(230,237,247,.35)", labelBackgroundColor: "#3f3f46" },
        horzLine: { color: "rgba(230,237,247,.35)", labelBackgroundColor: "#3f3f46" },
      },
    });
    const s = c.addSeries(CandlestickSeries, {
      upColor: UP,
      downColor: DN,
      borderVisible: false,
      wickUpColor: UP,
      wickDownColor: DN,
      priceLineStyle: LineStyle.Dotted,
      priceFormat: { type: "price", precision: digits, minMove: digits ? 0.05 : 1 },
    });
    const cl = c.addSeries(LineSeries, {
      color: "#e4e4e7",
      lineWidth: 2,
      visible: false,
      priceLineStyle: LineStyle.Dotted,
      priceFormat: { type: "price", precision: digits, minMove: digits ? 0.05 : 1 },
    });
    const v = c.addSeries(HistogramSeries, { priceScaleId: "vol", priceLineVisible: false, lastValueVisible: false });
    c.priceScale("vol").applyOptions({ scaleMargins: { top: 0.88, bottom: 0 } });
    c.subscribeCrosshairMove((p) => setHover(p.time ? Number(p.time) - IST : null));
    const bump = () => requestAnimationFrame(measure);
    c.timeScale().subscribeVisibleLogicalRangeChange(bump);
    const ro = new ResizeObserver(bump);
    ro.observe(box.current);
    chart.current = c;
    candles.current = s;
    closeLine.current = cl;
    volume.current = v;
    shape.current = { first: 0, len: 0, last: 0 };
    setGen((g) => g + 1); // effects below draw again on the new chart
    return () => {
      ro.disconnect();
      c.remove();
      chart.current = null;
      candles.current = null;
      closeLine.current = null;
      volume.current = null;
      line.current = null;
    };
  }, [digits, measure]);

  useEffect(() => {
    strikesRef.current = strikes;
    requestAnimationFrame(measure);
  }, [strikes, measure]);

  // lower pane on / off
  useEffect(() => {
    const c = chart.current;
    if (!c) return;
    if (hasLower && !line.current) {
      line.current = c.addSeries(LineSeries, { color: "#38bdf8", lineWidth: 2, priceLineVisible: false }, 1);
      c.panes()[1]?.setHeight(90);
    }
    if (!hasLower && line.current) {
      c.removeSeries(line.current);
      line.current = null;
    }
  }, [hasLower, gen]);

  // candles: update the last one in place, reload on a new series
  useEffect(() => {
    const s = candles.current;
    const v = volume.current;
    if (!s || !v) return;
    const data = bars.map((b) => ({ time: ct(b.t), open: b.o, high: b.h, low: b.l, close: b.c }));
    const withVol = bars.some((b) => b.v > 0);
    const vols = bars.map((b) => ({ time: ct(b.t), value: b.v, color: b.c >= b.o ? "rgba(34,197,94,.25)" : "rgba(239,68,68,.25)" }));
    const prev = shape.current;
    const same = bars.length > 0 && prev.first === bars[0].t && (bars.length === prev.len || bars.length === prev.len + 1);
    const closes = bars.map((b) => ({ time: ct(b.t), value: b.c }));
    if (same) {
      s.update(data[data.length - 1]);
      if (closes.length) closeLine.current?.update(closes[closes.length - 1]);
      if (withVol) v.update(vols[vols.length - 1]);
    } else {
      s.setData(data);
      closeLine.current?.setData(closes);
      v.setData(withVol ? vols : []);
      chart.current?.timeScale().fitContent();
    }
    shape.current = { first: bars[0]?.t ?? 0, len: bars.length, last: bars[bars.length - 1]?.c ?? 0 };
    requestAnimationFrame(measure);
  }, [bars, measure, gen]);

  useEffect(() => {
    const l = line.current;
    if (!l || !lower) return;
    l.applyOptions({
      priceFormat:
        lower.label === "OI"
          ? { type: "custom", formatter: (v: number) => compact(v), minMove: 1 }
          : { type: "price", precision: lower.digits, minMove: 1 / 10 ** lower.digits },
    });
    l.setData(lower.points.map((p) => ({ time: ct(p.t), value: p.v })));
  }, [lower, hasLower, gen]);

  // candles or a close line
  useEffect(() => {
    candles.current?.applyOptions({ visible: !asLine });
    closeLine.current?.applyOptions({ visible: asLine, color: theme === "light" ? "#18181b" : "#e4e4e7" });
  }, [asLine, theme, gen]);

  // index chart: keep +/- 110 points around the price in view, so nearby strikes show
  const padded = !!strikes;
  useEffect(() => {
    const s = candles.current;
    if (!s) return;
    s.applyOptions({
      autoscaleInfoProvider: (orig: () => { priceRange: { minValue: number; maxValue: number } } | null) => {
        const r = orig();
        const last = shape.current.last;
        if (!r || !padded || !last) return r;
        return {
          ...r,
          priceRange: { minValue: Math.min(r.priceRange.minValue, last - 110), maxValue: Math.max(r.priceRange.maxValue, last + 110) },
        };
      },
    });
  }, [padded, digits, gen]);

  // support / resistance lines (most put / call OI)
  useEffect(() => {
    const s = candles.current;
    if (!s) return;
    const lines = [
      support ? s.createPriceLine({ price: support, color: PE, lineStyle: LineStyle.Dashed, lineWidth: 1, axisLabelVisible: false, title: "Support" }) : null,
      resistance ? s.createPriceLine({ price: resistance, color: CE, lineStyle: LineStyle.Dashed, lineWidth: 1, axisLabelVisible: false, title: "Resistance" }) : null,
    ];
    return () => {
      if (candles.current !== s) return; // the chart is already gone
      lines.forEach((l) => l && s.removePriceLine(l));
    };
  }, [support, resistance, gen]);

  // paper trades: B / S marks and the open position's entry / stop / target
  const marksKey = JSON.stringify(marks ?? []);
  useEffect(() => {
    const s = asLine ? closeLine.current : candles.current;
    const list: TradeMark[] = JSON.parse(marksKey);
    if (!s || !list.length || !bars.length) return;
    const placed = snapMarks(
      bars.map((b) => b.t),
      list,
    );
    const plugin = createSeriesMarkers(
      s,
      placed.map((m) => ({
        time: ct(m.at),
        position: m.side === "buy" ? ("belowBar" as const) : ("aboveBar" as const),
        shape: m.side === "buy" ? ("arrowUp" as const) : ("arrowDown" as const),
        color: m.side === "buy" ? UP : DN,
        text: m.text,
      })),
    );
    return () => {
      if (s !== candles.current && s !== closeLine.current) return; // the chart is already gone
      try {
        plugin.detach();
      } catch {
        // the chart is already gone
      }
    };
  }, [marksKey, bars, asLine, gen]);

  const levelsKey = JSON.stringify(levels ?? []);
  useEffect(() => {
    const s = candles.current;
    const list: PriceLevel[] = JSON.parse(levelsKey);
    if (!s || !list.length) return;
    const made = list.map((l) =>
      s.createPriceLine({ price: l.price, color: LEVEL[l.kind], lineStyle: l.kind === "entry" ? LineStyle.Solid : LineStyle.Dashed, lineWidth: 1, axisLabelVisible: true, title: l.title }),
    );
    return () => {
      if (candles.current !== s) return;
      made.forEach((l) => s.removePriceLine(l));
    };
  }, [levelsKey, gen]);

  const at = hover !== null ? bars.find((b) => b.t === hover) : bars[bars.length - 1];
  const fmt = digits ? f2 : f0;
  const lowerAt = lower && at ? lower.points.find((p) => p.t === at.t) : undefined;

  return (
    <div className="relative flex h-full min-h-0 w-full">
      <div className="relative min-w-0 flex-1">
        <div ref={box} className="absolute inset-0" />
        {at && (
          <div className={`pointer-events-none absolute left-2.5 top-2 z-10 flex flex-wrap gap-x-2.5 font-fmono text-f-mu ${compactLegend ? "text-[11px]" : "text-xs"}`}>
            {!compactLegend && <span>{name} · {tf} · {hhmm(at.t)}</span>}
            {compactLegend && <span>{tf} · {hhmm(at.t)}</span>}
            <span>O <b className="font-medium text-f-tx">{fmt(at.o)}</b></span>
            <span>H <b className="font-medium text-f-tx">{fmt(at.h)}</b></span>
            <span>L <b className="font-medium text-f-tx">{fmt(at.l)}</b></span>
            <span>C <b className={`font-medium ${at.c >= at.o ? "text-f-up" : "text-f-dn"}`}>{fmt(at.c)}</b></span>
            {lower && lowerAt && (
              <span>
                {lower.label} <b className="font-medium text-f-am">{lower.label === "OI" ? compact(lowerAt.v) : lowerAt.v.toFixed(lower.digits)}</b>
              </span>
            )}
          </div>
        )}
        {strikes && <StrikeLines pos={pos} />}
      </div>
      {strikes && <OiGutter strikes={strikes} pos={pos} support={support} resistance={resistance} />}
    </div>
  );
}

type Placed = StrikeOi & { y: number };

function StrikeLines({ pos }: { pos: Placed[] }) {
  return (
    <div className="pointer-events-none absolute inset-y-0 left-0 right-[60px] overflow-hidden" aria-hidden>
      {pos.map((k) => (
        <div key={k.strike} className="absolute inset-x-0 border-t border-dashed border-[rgba(91,104,128,.14)]" style={{ top: k.y }} />
      ))}
    </div>
  );
}

function OiGutter({
  strikes,
  pos,
  support,
  resistance,
}: {
  strikes: StrikeOi[];
  pos: Placed[];
  support?: number | null;
  resistance?: number | null;
}) {
  const max = Math.max(1, ...strikes.flatMap((k) => [k.ce, k.pe]));
  return (
    <div className="relative w-[112px] flex-none overflow-hidden border-l border-f-ln" data-testid="oi-gutter">
      <div className="absolute left-2 top-1.5 flex items-center gap-1.5 font-fmono text-[10px] text-f-z">
        OI <span className="text-f-ce">■</span>
        <span className="text-f-pe">■</span>
      </div>
      {pos.map((k) => (
        <div key={k.strike} className="absolute inset-x-0" style={{ top: k.y - 4 }}>
          <div className="h-[3px] rounded-r-sm bg-f-ce/80 transition-[width] duration-500" style={{ width: `${(k.ce / max) * 64}px`, marginLeft: 6 }} />
          <div className="mt-[2px] h-[3px] rounded-r-sm bg-f-pe/80 transition-[width] duration-500" style={{ width: `${(k.pe / max) * 64}px`, marginLeft: 6 }} />
          <span
            className={`absolute right-1 top-[-3px] font-fmono text-[10px] ${
              k.strike === resistance ? "text-f-ce" : k.strike === support ? "text-f-pe" : "text-f-z"
            }`}
          >
            {f0(k.strike)}
          </span>
        </div>
      ))}
    </div>
  );
}

/** Shown over the chart area while its candles are on the way. */
export function ChartWait() {
  return <p className="pointer-events-none absolute inset-x-0 top-24 z-10 animate-pulse text-center text-sm text-f-mu">Loading chart…</p>;
}
