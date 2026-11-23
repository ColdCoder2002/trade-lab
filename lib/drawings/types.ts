/** Chart drawings: same shape as backend/api/routes/drawings.py. */

import type { Timeframes } from "@/lib/indicators/studies";

/** Anchor points per kind: a number = fixed clicks, "free" = brush stroke, "multi" = click until double-click / Enter. */
export const KINDS = {
  // Lines
  trend: 2, ray: 2, info: 2, extended: 2, angle: 2, hline: 1, hray: 1, vline: 1, cross: 1,
  // Channels
  parallel: 3, regression: 2, flattop: 3, disjoint: 3,
  // Pitchforks
  pitchfork: 3, schiff: 3, mschiff: 3, insidefork: 3,
  // Fibonacci
  fibret: 2, fibext: 3, fibchannel: 3, fibtime: 2, fibfan: 2, fibtrendtime: 3, fibcircles: 2, fibspiral: 2, fibarcs: 2, fibwedge: 3, pitchfan: 3,
  // Gann
  gannbox: 2, gannsqfixed: 2, gannsquare: 2, gannfan: 2,
  // Patterns
  xabcd: 5, cypher: 5, hs: 7, abcd: 4, trianglepat: 4, threedrives: 7,
  elliott5: 6, elliottabc: 4, elliotttri: 6, elliottdouble: 4, elliotttriple: 6,
  // Cycles
  cyclic: 2, timecycles: 2, sine: 2,
  // Projection
  long: 3, short: 3, forecast: 2, barspattern: 3, ghostfeed: "multi", projection: 3,
  // Volume-based
  avwap: 1, fixedvp: 2,
  // Measurer
  pricerange: 2, daterange: 2, dprange: 2,
  // Brushes
  brush: "free", highlighter: "free",
  // Arrows
  arrowmarker: 2, arrow: 2, arrowup: 1, arrowdown: 1,
  // Shapes
  rect: 2, rotrect: 3, path: "multi", circle: 2, ellipse: 2, polyline: "multi", triangle: 3, arc: 3, curve: 3, dcurve: 3,
  // Text & notes
  text: 1, atext: 1, note: 1, pricenote: 2, callout: 2, pricelabel: 1, signpost: 1, flag: 1, comment: 1, pin: 1,
  // Icons
  emoji: 1,
} as const;

export type DrawingKind = keyof typeof KINDS;
/** Tools that are used once and never saved (ruler, zoom). */
export type TempKind = "measure" | "zoom";
export type ToolKind = DrawingKind | TempKind;
export type LineStyleName = "solid" | "dashed" | "dotted";

/** Anchor: real epoch seconds (not the IST-shifted chart time) + price. */
export type Anchor = { t: number; p: number };

export type Level = { value: number; color: string; visible: boolean };

export type DrawStyle = {
  color: string;
  width: number;
  line: LineStyleName;
  extendLeft: boolean;
  extendRight: boolean;
  showPrice: boolean;
  text: string;
  textColor: string;
  fontSize: number;
  fill: string;
  fillOn: boolean;
  levels: Level[];
  labels: boolean;
  reverse: boolean;
  qty: number;
  arrowStart: boolean;
  arrowEnd: boolean;
};

export type Drawing = {
  id: string;
  kind: DrawingKind;
  points: Anchor[];
  style: DrawStyle;
  locked: boolean;
  hidden: boolean;
  show: Timeframes;
};

export const DEFAULT_STYLE: DrawStyle = {
  color: "#2962ff",
  width: 2,
  line: "solid",
  extendLeft: false,
  extendRight: false,
  showPrice: true,
  text: "",
  textColor: "#2962ff",
  fontSize: 14,
  fill: "rgba(41,98,255,0.15)",
  fillOn: true,
  levels: [],
  labels: true,
  reverse: false,
  qty: 1,
  arrowStart: false,
  arrowEnd: false,
};

export const ALL_SHOWN: Timeframes = { minutes: true, hours: true, days: true, weeks: true, months: true };

export const newId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 20);

export type CursorMode = "cross" | "dot" | "arrow" | "eraser";
export type Magnet = "off" | "weak" | "strong";

/** Fill in defaults for anything missing (older saves, partial data). */
export function normalize(d: Partial<Drawing> & Pick<Drawing, "id" | "kind" | "points">): Drawing {
  return {
    ...d,
    style: { ...DEFAULT_STYLE, ...d.style, levels: d.style?.levels ?? [] },
    locked: d.locked ?? false,
    hidden: d.hidden ?? false,
    show: { ...ALL_SHOWN, ...d.show },
  };
}
