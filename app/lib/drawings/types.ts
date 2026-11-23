/** Chart drawings: same shape as backend/drawings.py. */

import type { Timeframes } from "../studies";

export type DrawingKind = "trend" | "ray" | "info" | "extended" | "angle" | "hline" | "hray" | "vline" | "cross";
export type LineStyleName = "solid" | "dashed" | "dotted";

/** Anchor: real epoch seconds (not the IST-shifted chart time) + price. */
export type Anchor = { t: number; p: number };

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
};

export const ALL_SHOWN: Timeframes = { minutes: true, hours: true, days: true, weeks: true, months: true };

export const newId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 20);

export type CursorMode = "cross" | "dot" | "arrow" | "eraser";
export type Magnet = "off" | "weak" | "strong";
