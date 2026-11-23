/** Drawing tool catalogue: how each tool is placed, drawn and hit-tested. */

import { angleDeg, dist, distToLine, extend, moveStats, span, type Px } from "./geometry";
import type { Anchor, DrawStyle, Drawing, DrawingKind } from "./types";

export type View = {
  w: number;
  h: number;
  toPx: (a: Anchor) => Px;
  fmtPrice: (p: number) => string;
  barsBetween: (t1: number, t2: number) => number;
  bg: string;
};

export type ToolDef = {
  kind: DrawingKind;
  label: string;
  section: string;
  icon: string;
  shortcut?: string;
  /** Clicks needed to place it (= anchor points). */
  clicks: number;
  defaults?: Partial<DrawStyle>;
  options: { extend?: boolean; priceLabel?: boolean };
  /** Always-on axis labels (price for horizontal lines, time for vertical). */
  axis: "price" | "time" | "both" | "none";
  render: (ctx: CanvasRenderingContext2D, d: Drawing, px: Px[], v: View) => void;
  /** Distance in px from the pointer to the drawing body. */
  hit: (d: Drawing, px: Px[], p: Px, v: View) => number;
};

// ---- canvas helpers ----

export function applyLine(ctx: CanvasRenderingContext2D, s: DrawStyle) {
  ctx.strokeStyle = s.color;
  ctx.lineWidth = s.width;
  ctx.lineCap = "round";
  const w = s.width;
  ctx.setLineDash(s.line === "dashed" ? [6 * w, 4 * w] : s.line === "dotted" ? [w, 3 * w] : []);
}

function seg(ctx: CanvasRenderingContext2D, a: Px, b: Px) {
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
}

/** Text placed along the line a-b (kept upright), just above it. */
export function lineText(ctx: CanvasRenderingContext2D, s: DrawStyle, a: Px, b: Px) {
  if (!s.text) return;
  let ang = Math.atan2(b.y - a.y, b.x - a.x);
  if (ang > Math.PI / 2 || ang < -Math.PI / 2) ang += Math.PI;
  ctx.save();
  ctx.translate((a.x + b.x) / 2, (a.y + b.y) / 2);
  ctx.rotate(ang);
  ctx.font = `${s.fontSize}px system-ui, sans-serif`;
  ctx.fillStyle = s.textColor;
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  ctx.setLineDash([]);
  ctx.fillText(s.text, 0, -4);
  ctx.restore();
}

/** Rounded label box (Info Line stats, angle values). */
export function labelBox(ctx: CanvasRenderingContext2D, lines: string[], at: Px, color: string) {
  ctx.save();
  ctx.setLineDash([]);
  ctx.font = "12px system-ui, sans-serif";
  const pad = 6;
  const lh = 16;
  const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + pad * 2;
  const h = lines.length * lh + pad;
  const x = at.x + 8;
  const y = at.y + 8;
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.9;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 4);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#ffffff";
  ctx.textBaseline = "top";
  lines.forEach((l, i) => ctx.fillText(l, x + pad, y + pad / 2 + i * lh + 1));
  ctx.restore();
}

const signed = (n: number, digits = 2) => `${n >= 0 ? "+" : ""}${n.toFixed(digits)}`;

// ---- two-point lines ----

function lineTool(
  kind: DrawingKind,
  label: string,
  icon: string,
  ext: (s: DrawStyle) => [boolean, boolean],
  extra?: (ctx: CanvasRenderingContext2D, d: Drawing, px: Px[], v: View) => void,
  shortcut?: string,
): ToolDef {
  return {
    kind,
    label,
    section: "Lines",
    icon,
    shortcut,
    clicks: 2,
    options: { extend: kind === "trend" || kind === "info" || kind === "angle" },
    axis: "none",
    render: (ctx, d, px, v) => {
      const [ea, eb] = ext(d.style);
      const [a, b] = extend(px[0], px[1], ea, eb, v.w + v.h);
      applyLine(ctx, d.style);
      seg(ctx, a, b);
      lineText(ctx, d.style, px[0], px[1]);
      extra?.(ctx, d, px, v);
    },
    hit: (d, px, p) => {
      const [ea, eb] = ext(d.style);
      return distToLine(p, px[0], px[1], ea, eb);
    },
  };
}

const own = (s: DrawStyle): [boolean, boolean] => [s.extendLeft, s.extendRight];

function infoExtra(ctx: CanvasRenderingContext2D, d: Drawing, px: Px[], v: View) {
  const [a, b] = d.points;
  const st = moveStats(a.p, b.p, a.t, b.t, v.barsBetween(a.t, b.t));
  const lines = [
    `${signed(st.change)} (${signed(st.pct)}%)`,
    `${st.bars} bars, ${span(st.seconds)}`,
    `${angleDeg(px[0], px[1]).toFixed(2)}°`,
  ];
  labelBox(ctx, lines, { x: Math.max(px[0].x, px[1].x), y: Math.max(px[0].y, px[1].y) }, st.change >= 0 ? "#089981" : "#f23645");
}

function angleExtra(ctx: CanvasRenderingContext2D, d: Drawing, px: Px[]) {
  const [a, b] = px;
  const len = Math.max(30, Math.min(dist(a, b), 80));
  const dir = b.x >= a.x ? 1 : -1;
  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.lineWidth = 1;
  seg(ctx, a, { x: a.x + dir * len, y: a.y });
  const deg = angleDeg(a, b);
  const r = Math.min(30, len * 0.6);
  const end = -Math.atan2(a.y - b.y, b.x - a.x);
  ctx.setLineDash([]);
  ctx.beginPath();
  if (dir > 0) ctx.arc(a.x, a.y, r, Math.min(0, end), Math.max(0, end));
  else ctx.arc(a.x, a.y, r, Math.min(Math.PI, end < 0 ? end + 2 * Math.PI : end), Math.max(Math.PI, end < 0 ? end + 2 * Math.PI : end));
  ctx.stroke();
  ctx.font = "12px system-ui, sans-serif";
  ctx.fillStyle = d.style.color;
  ctx.textBaseline = "middle";
  ctx.textAlign = dir > 0 ? "left" : "right";
  ctx.fillText(`${deg.toFixed(2)}°`, a.x + dir * (r + 6), a.y + (deg >= 0 ? -10 : 10));
  ctx.restore();
}

// ---- one-point lines ----

function priceTag(ctx: CanvasRenderingContext2D, d: Drawing, y: number, x: number) {
  if (!d.style.text) return;
  ctx.save();
  ctx.setLineDash([]);
  ctx.font = `${d.style.fontSize}px system-ui, sans-serif`;
  ctx.fillStyle = d.style.textColor;
  ctx.textBaseline = "bottom";
  ctx.fillText(d.style.text, x + 6, y - 4);
  ctx.restore();
}

// Icons: 28x28 stroke paths. c() draws a small circle (anchor dot).
const c = (x: number, y: number, r = 2.2) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
export const ICONS = {
  trend: `M8.5 19.5L19.5 8.5${c(7, 21)}${c(21, 7)}`,
  ray: `M8.5 19.5l3.9-3.9M15.6 12.4L25 3${c(7, 21)}${c(14, 14)}`,
  info: `M8.5 17.5L17 9${c(7, 19)}${c(18.5, 7.5)}M17 18h7v5h-7z`,
  extended: `M3 25l6.4-6.4M12.6 15.4l2.8-2.8M18.6 9.4L25 3${c(11, 17)}${c(17, 11)}`,
  angle: `M8.5 19.5L20 8${c(7, 21)}${c(21.5, 6.5)}M9 21h15M14 21a7 7 0 0 0-2-5`,
  hline: `M3 14h8.8M16.2 14H25${c(14, 14)}`,
  hray: `M8.2 14H25${c(6, 14)}`,
  vline: `M14 3v8.8M14 16.2V25${c(14, 14)}`,
  cross: `M3 14h8.8M16.2 14H25M14 3v8.8M14 16.2V25${c(14, 14)}`,
  cursorCross: "M14 4v8M14 16v8M4 14h8M16 14h8",
  cursorDot: c(14, 14, 3),
  cursorArrow: "M9 5l12 9-5.5 1.2L19 22l-2.4 1.1-3.4-6.8L9 20z",
  eraser: "M10 22h12M5.5 17.5l9-9a2 2 0 0 1 2.8 0l3.2 3.2a2 2 0 0 1 0 2.8L14 21H9.5z M10 13l5 5",
  magnet: "M7 6v8a7 7 0 0 0 14 0V6h-4v8a3 3 0 0 1-6 0V6zM7 10h4M17 10h4",
  stay: "M5 23l3-1 12-12-2-2L6 20zM16 6l2-2 4 4-2 2M19 19l4 4M23 19l-4 4",
  lock: "M8 13h12v10H8zM10.5 13V9.5a3.5 3.5 0 0 1 7 0V13",
  unlock: "M8 13h12v10H8zM10.5 13V9.5a3.5 3.5 0 0 1 6.8-1.2",
  eye: "M3 14s4-7 11-7 11 7 11 7-4 7-11 7S3 14 3 14zM14 17a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  eyeOff: "M4 4l20 20M11.5 7.4A11 11 0 0 1 14 7c7 0 11 7 11 7a19 19 0 0 1-3.4 4.3M7.5 7.8C4.6 9.8 3 14 3 14s4 7 11 7a10.6 10.6 0 0 0 5.6-1.6",
  trash: "M6 8h16M11.5 12v8M16.5 12v8M8 8l1 15h10l1-15M11 8V5h6v3",
  gear: "M14 17a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM14 4l2 3 3.5-1 .5 3.5 3 2-2 3 2 3-3 2-.5 3.5L16 21l-2 3-2-3-3.5 1-.5-3.5-3-2 2-3-2-3 3-2L8.5 6 12 7z",
} as const;

export const TOOLS: ToolDef[] = [
  lineTool("trend", "Trend Line", ICONS.trend, own, undefined, "Alt+T"),
  lineTool("ray", "Ray", ICONS.ray, () => [false, true]),
  lineTool("info", "Info Line", ICONS.info, own, infoExtra),
  lineTool("extended", "Extended Line", ICONS.extended, () => [true, true]),
  lineTool("angle", "Trend Angle", ICONS.angle, own, angleExtra),
  {
    kind: "hline",
    label: "Horizontal Line",
    section: "Lines",
    icon: ICONS.hline,
    shortcut: "Alt+H",
    clicks: 1,
    options: { priceLabel: true },
    axis: "price",
    render: (ctx, d, px, v) => {
      applyLine(ctx, d.style);
      seg(ctx, { x: 0, y: px[0].y }, { x: v.w, y: px[0].y });
      priceTag(ctx, d, px[0].y, 0);
    },
    hit: (_, px, p) => Math.abs(p.y - px[0].y),
  },
  {
    kind: "hray",
    label: "Horizontal Ray",
    section: "Lines",
    icon: ICONS.hray,
    shortcut: "Alt+J",
    clicks: 1,
    options: { priceLabel: true },
    axis: "price",
    render: (ctx, d, px, v) => {
      applyLine(ctx, d.style);
      seg(ctx, px[0], { x: v.w, y: px[0].y });
      priceTag(ctx, d, px[0].y, px[0].x);
    },
    hit: (_, px, p) => (p.x >= px[0].x - 4 ? Math.abs(p.y - px[0].y) : Infinity),
  },
  {
    kind: "vline",
    label: "Vertical Line",
    section: "Lines",
    icon: ICONS.vline,
    shortcut: "Alt+V",
    clicks: 1,
    options: {},
    axis: "time",
    render: (ctx, d, px, v) => {
      applyLine(ctx, d.style);
      seg(ctx, { x: px[0].x, y: 0 }, { x: px[0].x, y: v.h });
    },
    hit: (_, px, p) => Math.abs(p.x - px[0].x),
  },
  {
    kind: "cross",
    label: "Cross Line",
    section: "Lines",
    icon: ICONS.cross,
    shortcut: "Alt+C",
    clicks: 1,
    options: { priceLabel: true },
    axis: "both",
    render: (ctx, d, px, v) => {
      applyLine(ctx, d.style);
      seg(ctx, { x: 0, y: px[0].y }, { x: v.w, y: px[0].y });
      seg(ctx, { x: px[0].x, y: 0 }, { x: px[0].x, y: v.h });
    },
    hit: (_, px, p) => Math.min(Math.abs(p.x - px[0].x), Math.abs(p.y - px[0].y)),
  },
];

export const toolByKind = (k: string) => TOOLS.find((t) => t.kind === k);

/** Rail groups (TradingView order). Later batches add more groups and sections. */
export const TOOL_GROUPS: { id: string; label: string; kinds: DrawingKind[] }[] = [
  { id: "lines", label: "Trend line tools", kinds: ["trend", "ray", "info", "extended", "angle", "hline", "hray", "vline", "cross"] },
];

/** Keyboard shortcut (e.g. Alt+T) → tool. */
export function toolForShortcut(e: { altKey: boolean; ctrlKey: boolean; metaKey: boolean; code: string }): DrawingKind | null {
  if (!e.altKey || e.ctrlKey || e.metaKey || !e.code.startsWith("Key")) return null;
  const k = `Alt+${e.code.slice(3)}`;
  return TOOLS.find((t) => t.shortcut === k)?.kind ?? null;
}
