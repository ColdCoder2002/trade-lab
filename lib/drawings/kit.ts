/** Shared building blocks for drawing tools. */

import { withAlpha } from "@/lib/color";
import type { Px } from "@/lib/drawings/geometry";
import type { Prim } from "@/lib/drawings/prims";
import type { Anchor, DrawStyle, Drawing, Level, ToolKind } from "@/lib/drawings/types";

export type Bars = { times: number[]; open: number[]; high: number[]; low: number[]; close: number[]; volume: number[] };

export type View = {
  w: number;
  h: number;
  toPx: (a: Anchor) => Px;
  fmtPrice: (p: number) => string;
  fmtTime: (t: number) => string;
  barsBetween: (t1: number, t2: number) => number;
  bg: string;
  bars: Bars;
  /** Real epoch → fractional bar index. */
  logical: (t: number) => number;
  /** Fractional bar index → x. */
  xOfL: (l: number) => number;
  /** y → price. */
  priceAt: (y: number) => number;
};

export type ToolOptions = {
  extend?: boolean;
  priceLabel?: boolean;
  fill?: boolean;
  /** Default levels (Fibonacci, Gann, pitchfork); shows the Levels editor. */
  levels?: Level[];
  labels?: boolean;
  reverse?: boolean;
  qty?: boolean;
  arrows?: boolean;
  /** Text tab (default true). */
  text?: boolean;
};

export type ToolDef = {
  kind: ToolKind;
  label: string;
  section: string;
  icon: string;
  shortcut?: string;
  /** Anchor clicks, "free" (press-drag brush) or "multi" (click points, double-click / Enter to finish). */
  clicks: number | "free" | "multi";
  defaults?: Partial<DrawStyle>;
  options: ToolOptions;
  /** Always-on axis labels. */
  axis: "price" | "time" | "both" | "none";
  build: (d: Drawing, px: Px[], v: View) => Prim[];
  /** Add derived points after the clicks (e.g. the stop of a Long Position). */
  complete?: (pts: Anchor[], v: View) => Anchor[];
  /** Anchored to the screen, not to price/time (points hold x/y fractions * 1e6). */
  screen?: boolean;
  /** Not saved: ruler (measure) and zoom. */
  temp?: "measure" | "zoom";
  /** Open the text editor right after placing. */
  editText?: boolean;
  /** Draw handles on every anchor (off for brush strokes). */
  handles?: boolean;
};

// ---- vector helpers ----
export const lerp = (a: Px, b: Px, t: number): Px => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
export const mid = (a: Px, b: Px) => lerp(a, b, 0.5);
export const add = (a: Px, b: Px): Px => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Px, b: Px): Px => ({ x: a.x - b.x, y: a.y - b.y });

// ---- style helpers ----
export const fillOf = (d: Drawing) => (d.style.fillOn ? d.style.fill : undefined);
export const bandFill = (color: string, d: Drawing) => (d.style.fillOn ? withAlpha(color, 0.12) : undefined);

export function levelsOf(d: Drawing, defaults: Level[] = []): Level[] {
  return (d.style.levels.length ? d.style.levels : defaults).filter((l) => l.visible);
}

export const lv = (value: number, color: string, visible = true): Level => ({ value, color, visible });

const FIB_COLORS: Record<string, string> = {
  "0": "#787b86",
  "0.236": "#f23645",
  "0.382": "#ff9800",
  "0.5": "#4caf50",
  "0.618": "#089981",
  "0.786": "#00bcd4",
  "1": "#787b86",
  "1.272": "#9c27b0",
  "1.414": "#e91e63",
  "1.618": "#2962ff",
  "2": "#f23645",
  "2.618": "#f23645",
  "3.618": "#9c27b0",
  "4.236": "#e91e63",
};
export const fibColor = (v: number) => FIB_COLORS[String(v)] ?? "#787b86";
export const fibLevels = (values: number[]) => values.map((v) => lv(v, fibColor(v)));

export const FIB_RET = fibLevels([0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618, 2.618, 3.618, 4.236]);
export const FIB_SHORT = fibLevels([0.236, 0.382, 0.5, 0.618, 0.786, 1]);
export const FIB_TIME = fibLevels([0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89]);

export const signed = (n: number, digits = 2) => `${n >= 0 ? "+" : ""}${n.toFixed(digits)}`;

/** Label for a level line, e.g. "0.618 (1234.50)". */
export function levelLabel(d: Drawing, value: number, price?: number, v?: View): string {
  if (!d.style.labels) return "";
  return price !== undefined && v ? `${value} (${v.fmtPrice(price)})` : `${value}`;
}

/** The user's text, drawn along/near a point, when set. */
export function textPrim(d: Drawing, at: Px, align: CanvasTextAlign = "center", base: CanvasTextBaseline = "bottom"): Prim[] {
  return d.style.text ? [{ t: "text", at, text: d.style.text, color: d.style.textColor, size: d.style.fontSize, align, base }] : [];
}

/** Arrow heads from the style (Path, Arrow, lines). */
export const arrows = (d: Drawing) => ({ arrowA: d.style.arrowStart, arrowB: d.style.arrowEnd });

// Icons: 28x28 stroke paths. c() draws a small anchor dot.
export const c = (x: number, y: number, r = 2.2) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
