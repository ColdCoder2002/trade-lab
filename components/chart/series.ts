/** Builds the price series and every indicator plot on a Lightweight Charts instance. */

import {
  AreaSeries,
  BaselineSeries,
  CandlestickSeries,
  HistogramSeries,
  LineSeries,
  LineStyle,
  LineType,
  type IChartApi,
  type ISeriesApi,
  type LineWidth,
  type SeriesType,
} from "lightweight-charts";

import { DOWN, UP, type Ohlcv } from "@/components/chart/chart-theme";
import type { Num } from "@/lib/indicators/indicators";
import { defById, type StudyInstance } from "@/lib/indicators/studies";

export type PriceStyle = "candles" | "line" | "area";

const LINE_STYLE = { solid: LineStyle.Solid, dashed: LineStyle.Dashed, dotted: LineStyle.Dotted } as const;
const CLEAR = "rgba(0,0,0,0)";

/** Histogram bar colour: up/down candle, rising/falling, or sign. */
export function barUp(by: "sign" | "candle" | "rising" | undefined, vals: Num[], i: number, bar: Ohlcv): boolean {
  const v = vals[i] ?? 0;
  if (by === "candle") return bar.close >= bar.open;
  if (by === "rising") return i === 0 || vals[i - 1] === null || v >= (vals[i - 1] as number);
  return v >= 0;
}

export function addPriceSeries(c: IChartApi, bars: Ohlcv[], style: PriceStyle): ISeriesApi<SeriesType> {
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
  return main;
}

/** Adds every visible indicator (own pane for oscillators) and returns the created series. */
export function plotStudies(
  c: IChartApi,
  bars: Ohlcv[],
  studies: StudyInstance[],
  outputs: Map<string, Record<string, Num[]>>,
  paneOf: Map<string, number>,
): ISeriesApi<SeriesType>[] {
  const added: ISeriesApi<SeriesType>[] = [];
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
      added.push(band);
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
      added.push(series);
      if (visible && !anchor) anchor = series;
    }
    if (anchor) {
      for (const l of levels) {
        if (!l.visible) continue;
        anchor.createPriceLine({ price: l.value, color: l.color, lineWidth: l.width as LineWidth, lineStyle: LINE_STYLE[l.line], axisLabelVisible: false });
      }
    }
  }
  // Price pane gets ~3x the space of each indicator pane.
  const panes = c.panes();
  panes.forEach((pn, i) => pn.setStretchFactor(i === 0 ? Math.max(3, panes.length) : 1));

  return added;
}
