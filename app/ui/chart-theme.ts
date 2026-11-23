import { ColorType, CrosshairMode, type DeepPartial, type ChartOptions, type UTCTimestamp } from "lightweight-charts";

import type { ApiCandle } from "../lib/api";

export const UP = "#22c55e";
export const DOWN = "#ef4444";
const IST_OFFSET = 19800;

/** Lightweight Charts shows UTC; shifting by +5:30 makes the axis read in IST. */
export function chartTime(t: number): UTCTimestamp {
  return (t + IST_OFFSET) as UTCTimestamp;
}

export function istLabel(t: number, withTime: boolean): string {
  const d = new Date((t + IST_OFFSET) * 1000);
  const date = d.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  if (!withTime) return date;
  const time = d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "UTC" });
  return `${date}, ${time}`;
}

export type Ohlcv = { time: UTCTimestamp; open: number; high: number; low: number; close: number; volume: number; raw: number };

export function toOhlcv(c: ApiCandle[]): Ohlcv[] {
  return c.map((x) => ({
    time: chartTime(x.t),
    open: Number(x.o),
    high: Number(x.h),
    low: Number(x.l),
    close: Number(x.c),
    volume: x.v,
    raw: x.t,
  }));
}

export function baseOptions(intraday: boolean): DeepPartial<ChartOptions> {
  return {
    autoSize: true,
    layout: {
      background: { type: ColorType.Solid, color: "transparent" },
      textColor: "#a1a1aa",
      fontFamily: "var(--font-geist-sans), system-ui, sans-serif",
      attributionLogo: false,
    },
    grid: {
      vertLines: { color: "rgba(63,63,70,0.25)" },
      horzLines: { color: "rgba(63,63,70,0.25)" },
    },
    rightPriceScale: { borderColor: "rgba(63,63,70,0.6)" },
    timeScale: {
      borderColor: "rgba(63,63,70,0.6)",
      timeVisible: intraday,
      secondsVisible: false,
    },
    crosshair: { mode: CrosshairMode.Normal },
    localization: { locale: "en-IN" },
  };
}
