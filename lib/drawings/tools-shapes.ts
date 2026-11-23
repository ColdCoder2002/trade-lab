/** Shapes, brushes, arrows, text & notes and emoji. */

import { withAlpha } from "@/lib/color";
import { dist, type Px } from "@/lib/drawings/geometry";
import { add, arrows, c, fillOf, mid, sub, textPrim, type ToolDef } from "@/lib/drawings/kit";
import type { Prim } from "@/lib/drawings/prims";
import type { Drawing } from "@/lib/drawings/types";

const near = (a: Px, b: Px) => dist(a, b) <= 10;

function centerText(d: Drawing, at: Px): Prim[] {
  return textPrim(d, at, "center", "middle");
}

export const SHAPE_TOOLS: ToolDef[] = [
  {
    kind: "rect",
    label: "Rectangle",
    section: "Shapes",
    icon: `M5 7h18v14H5z${c(5, 7)}${c(23, 21)}`,
    shortcut: "Alt+Shift+R",
    clicks: 2,
    options: { fill: true, extend: true },
    axis: "none",
    build: (d, px, v) => {
      const [a, b] = px;
      const x0 = d.style.extendLeft ? 0 : Math.min(a.x, b.x);
      const x1 = d.style.extendRight ? v.w : Math.max(a.x, b.x);
      return [{ t: "poly", pts: [{ x: x0, y: a.y }, { x: x1, y: a.y }, { x: x1, y: b.y }, { x: x0, y: b.y }], closed: true, fill: fillOf(d) }, ...centerText(d, mid(a, b))];
    },
  },
  {
    kind: "rotrect",
    label: "Rotated Rectangle",
    section: "Shapes",
    icon: `M4 16L14 4l10 8-10 12z${c(4, 16)}${c(14, 4)}`,
    clicks: 3,
    options: { fill: true },
    axis: "none",
    build: (d, px) => {
      const [a, b, p3] = px;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const n = { x: -dy / len, y: dx / len };
      const h = (p3.x - a.x) * n.x + (p3.y - a.y) * n.y;
      const off = { x: n.x * h, y: n.y * h };
      return [{ t: "poly", pts: [a, b, add(b, off), add(a, off)], closed: true, fill: fillOf(d) }];
    },
  },
  {
    kind: "path",
    label: "Path",
    section: "Shapes",
    icon: `M4 22l6-10 6 6 8-12M20 6h4v4${c(4, 22)}${c(10, 12)}${c(16, 18)}`,
    clicks: "multi",
    defaults: { arrowEnd: true },
    options: { arrows: true },
    axis: "none",
    build: (d, px) => {
      const out: Prim[] = [{ t: "poly", pts: px }];
      const n = px.length;
      if (n >= 2 && d.style.arrowEnd) out.push({ t: "line", a: px[n - 2], b: px[n - 1], arrowB: true });
      if (n >= 2 && d.style.arrowStart) out.push({ t: "line", a: px[1], b: px[0], arrowB: true });
      return out;
    },
  },
  {
    kind: "circle",
    label: "Circle",
    section: "Shapes",
    icon: `M14 14m-9 0a9 9 0 1 0 18 0a9 9 0 1 0-18 0${c(14, 14)}${c(23, 14)}`,
    clicks: 2,
    options: { fill: true },
    axis: "none",
    build: (d, px) => [{ t: "circle", c: px[0], r: dist(px[0], px[1]), fill: fillOf(d) }, ...centerText(d, px[0])],
  },
  {
    kind: "ellipse",
    label: "Ellipse",
    section: "Shapes",
    icon: `M14 14m-10 0a10 6 0 1 0 20 0a10 6 0 1 0-20 0`,
    clicks: 2,
    options: { fill: true },
    axis: "none",
    build: (d, px) => [{ t: "ellipse", c: mid(px[0], px[1]), rx: Math.abs(px[1].x - px[0].x) / 2, ry: Math.abs(px[1].y - px[0].y) / 2, fill: fillOf(d) }, ...centerText(d, mid(px[0], px[1]))],
  },
  {
    kind: "polyline",
    label: "Polyline",
    section: "Shapes",
    icon: `M4 20l5-12 8 4 7-6-3 16z${c(4, 20)}${c(9, 8)}${c(17, 12)}`,
    clicks: "multi",
    options: { fill: true },
    axis: "none",
    build: (d, px) => {
      const closed = px.length > 2 && near(px[0], px[px.length - 1]);
      return [{ t: "poly", pts: closed ? px.slice(0, -1) : px, closed, fill: closed ? fillOf(d) : undefined }];
    },
  },
  {
    kind: "triangle",
    label: "Triangle",
    section: "Shapes",
    icon: `M14 5L24 22H4z${c(14, 5)}${c(24, 22)}${c(4, 22)}`,
    clicks: 3,
    options: { fill: true },
    axis: "none",
    build: (d, px) => [{ t: "poly", pts: px, closed: true, fill: fillOf(d) }],
  },
  {
    kind: "arc",
    label: "Arc",
    section: "Shapes",
    icon: `M4 20a12 12 0 0 1 20 0${c(4, 20)}${c(24, 20)}${c(14, 9)}`,
    clicks: 3,
    options: { fill: true },
    axis: "none",
    build: (d, px) => {
      const [a, b, top] = px;
      // Control point so the curve passes through the third point.
      const ctrl = sub({ x: top.x * 2, y: top.y * 2 }, mid(a, b));
      const pts: Px[] = [];
      for (let i = 0; i <= 30; i++) {
        const t = i / 30;
        const u = 1 - t;
        pts.push({ x: u * u * a.x + 2 * u * t * ctrl.x + t * t * b.x, y: u * u * a.y + 2 * u * t * ctrl.y + t * t * b.y });
      }
      return [{ t: "poly", pts, closed: true, fill: fillOf(d) }];
    },
  },
  {
    kind: "curve",
    label: "Curve",
    section: "Shapes",
    icon: `M4 22Q14 0 24 22${c(4, 22)}${c(24, 22)}`,
    clicks: 3,
    options: { arrows: true },
    axis: "none",
    build: (_, px) => [{ t: "curve", a: px[0], c1: px[2], b: px[1] }],
  },
  {
    kind: "dcurve",
    label: "Double Curve",
    section: "Shapes",
    icon: `M4 22C10 0 18 28 24 6${c(4, 22)}${c(24, 6)}`,
    clicks: 3,
    options: {},
    axis: "none",
    build: (_, px) => {
      const [a, m, b] = px;
      const c2 = sub({ x: (a.x + b.x), y: (a.y + b.y) }, m);
      return [{ t: "curve", a, c1: m, c2, b }];
    },
  },
];

export const BRUSH_TOOLS: ToolDef[] = [
  {
    kind: "brush",
    label: "Brush",
    section: "Brushes",
    icon: "M5 23c3 0 4-2 4-4s2-3 4-3M12 16L23 5l1 1-11 11",
    clicks: "free",
    handles: false,
    options: { text: false },
    axis: "none",
    build: (_, px) => [{ t: "path", pts: px, smooth: true, dash: "solid" }],
  },
  {
    kind: "highlighter",
    label: "Highlighter",
    section: "Brushes",
    icon: "M6 22l4-1 12-12-3-3L7 18zM4 25h12",
    clicks: "free",
    handles: false,
    defaults: { color: "rgba(255,235,59,0.45)", width: 4 },
    options: { text: false },
    axis: "none",
    build: (d, px) => [{ t: "path", pts: px, smooth: true, width: d.style.width * 4, dash: "solid" }],
  },
];

function arrowMark(d: Drawing, p: Px, up: boolean): Prim[] {
  const s = 10 + d.style.width * 2;
  const k = up ? 1 : -1;
  const tip = { x: p.x, y: p.y + k * 4 };
  const pts = [tip, { x: p.x + s, y: tip.y + k * s }, { x: p.x + s / 2.5, y: tip.y + k * s }, { x: p.x + s / 2.5, y: tip.y + k * s * 2 }, { x: p.x - s / 2.5, y: tip.y + k * s * 2 }, { x: p.x - s / 2.5, y: tip.y + k * s }, { x: p.x - s, y: tip.y + k * s }];
  return [{ t: "poly", pts, closed: true, fill: d.style.color, noStroke: true }, ...textPrim(d, { x: p.x, y: tip.y + k * (s * 2 + 6) }, "center", up ? "top" : "bottom")];
}

export const ARROW_TOOLS: ToolDef[] = [
  {
    kind: "arrowmarker",
    label: "Arrow Marker",
    section: "Arrows",
    icon: "M4 24L16 12l-3-3h11v11l-3-3L9 29z",
    clicks: 2,
    options: {},
    axis: "none",
    build: (d, px) => {
      const [a, b] = px;
      const len = dist(a, b) || 1;
      const u = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
      const n = { x: -u.y, y: u.x };
      const head = Math.min(len * 0.45, 24);
      const w = 5 + d.style.width;
      const base = { x: b.x - u.x * head, y: b.y - u.y * head };
      const pts = [
        { x: a.x + n.x * w * 0.5, y: a.y + n.y * w * 0.5 },
        { x: base.x + n.x * w, y: base.y + n.y * w },
        { x: base.x + n.x * w * 2.2, y: base.y + n.y * w * 2.2 },
        b,
        { x: base.x - n.x * w * 2.2, y: base.y - n.y * w * 2.2 },
        { x: base.x - n.x * w, y: base.y - n.y * w },
        { x: a.x - n.x * w * 0.5, y: a.y - n.y * w * 0.5 },
      ];
      return [{ t: "poly", pts, closed: true, fill: d.style.color, noStroke: true }, ...textPrim(d, { x: a.x, y: a.y + 14 }, "center", "top")];
    },
  },
  {
    kind: "arrow",
    label: "Arrow",
    section: "Arrows",
    icon: `M5 23L23 5M15 5h8v8`,
    clicks: 2,
    defaults: { arrowEnd: true },
    options: { arrows: true },
    axis: "none",
    build: (d, px) => [{ t: "line", a: px[0], b: px[1], ...arrows(d) }, ...textPrim(d, mid(px[0], px[1]))],
  },
  { kind: "arrowup", label: "Arrow Mark Up", section: "Arrows", icon: "M14 4l8 9h-5v11h-6V13H6z", clicks: 1, defaults: { color: "#089981" }, options: {}, axis: "none", build: (d, px) => arrowMark(d, px[0], true) },
  { kind: "arrowdown", label: "Arrow Mark Down", section: "Arrows", icon: "M14 24l8-9h-5V4h-6v11H6z", clicks: 1, defaults: { color: "#f23645" }, options: {}, axis: "none", build: (d, px) => arrowMark(d, px[0], false) },
];

const TEXT_DEFAULTS = { text: "Text", textColor: "#2962ff" };

function bubble(d: Drawing, at: Px, pointTo: Px | null, bg: string): Prim[] {
  const text = d.style.text || "Text";
  const size = d.style.fontSize;
  const lines = text.split("\n");
  const w = Math.max(...lines.map((l) => l.length * size * 0.58)) + 16;
  const h = lines.length * size * 1.25 + 12;
  const box = [{ x: at.x, y: at.y - h }, { x: at.x + w, y: at.y - h }, { x: at.x + w, y: at.y }, { x: at.x, y: at.y }];
  const out: Prim[] = [];
  if (pointTo) out.push({ t: "poly", pts: [{ x: at.x + 6, y: at.y }, pointTo, { x: at.x + 18, y: at.y }], closed: true, fill: bg, noStroke: true });
  out.push({ t: "poly", pts: box, closed: true, fill: bg, color: d.style.color, width: 1 });
  out.push({ t: "text", at: { x: at.x + 8, y: at.y - h / 2 }, text, color: d.style.textColor, size, align: "left", base: "middle" });
  return out;
}

export const TEXT_TOOLS: ToolDef[] = [
  {
    kind: "text",
    label: "Text",
    section: "Text & Notes",
    icon: "M6 6h16M14 6v17M10 23h8",
    clicks: 1,
    editText: true,
    defaults: { ...TEXT_DEFAULTS, fillOn: false },
    options: { fill: true },
    axis: "none",
    build: (d, px) => [{ t: "text", at: px[0], text: d.style.text || "Text", color: d.style.textColor, size: d.style.fontSize, align: "left", base: "middle", bg: d.style.fillOn ? d.style.fill : undefined }],
  },
  {
    kind: "atext",
    label: "Anchored Text",
    section: "Text & Notes",
    icon: "M6 6h16M14 6v13M10 19h8M4 24h20",
    clicks: 1,
    screen: true,
    editText: true,
    defaults: { ...TEXT_DEFAULTS, fillOn: false },
    options: { fill: true },
    axis: "none",
    build: (d, px) => [{ t: "text", at: px[0], text: d.style.text || "Text", color: d.style.textColor, size: d.style.fontSize, align: "left", base: "middle", bg: d.style.fillOn ? d.style.fill : undefined }],
  },
  {
    kind: "note",
    label: "Note",
    section: "Text & Notes",
    icon: "M6 4h16v16l-4 4H6zM18 24v-4h4M10 10h8M10 14h6",
    clicks: 1,
    editText: true,
    defaults: TEXT_DEFAULTS,
    options: {},
    axis: "none",
    build: (d, px) => [{ t: "circle", c: px[0], r: 7, fill: d.style.color }, { t: "text", at: px[0], text: "✎", color: "#ffffff", size: 9, align: "center" }, ...bubble(d, { x: px[0].x + 10, y: px[0].y - 10 }, null, withAlpha(d.style.color, 0.12))],
  },
  {
    kind: "pricenote",
    label: "Price Note",
    section: "Text & Notes",
    icon: `M4 22L14 12M14 6h10v8H14z${c(4, 22)}`,
    clicks: 2,
    options: { text: false },
    axis: "none",
    build: (d, px, v) => [
      { t: "line", a: px[0], b: px[1] },
      { t: "circle", c: px[0], r: 3, fill: d.style.color },
      { t: "text", at: px[1], text: v.fmtPrice(d.points[0].p), color: "#ffffff", size: d.style.fontSize, bg: d.style.color, align: "left", base: "middle", pad: 5 },
    ],
  },
  {
    kind: "callout",
    label: "Callout",
    section: "Text & Notes",
    icon: `M8 4h16v12H14l-6 8v-8H8z`,
    clicks: 2,
    editText: true,
    defaults: TEXT_DEFAULTS,
    options: {},
    axis: "none",
    build: (d, px) => bubble(d, { x: px[1].x, y: px[1].y }, px[0], withAlpha(d.style.color, 0.15)),
  },
  {
    kind: "pricelabel",
    label: "Price Label",
    section: "Text & Notes",
    icon: "M4 14l6-6h14v12H10z",
    clicks: 1,
    options: { text: false },
    axis: "none",
    build: (d, px, v) => {
      const text = v.fmtPrice(d.points[0].p);
      const w = text.length * d.style.fontSize * 0.58 + 14;
      const h = d.style.fontSize + 10;
      const p = px[0];
      return [
        { t: "poly", pts: [p, { x: p.x + 8, y: p.y - h / 2 }, { x: p.x + 8 + w, y: p.y - h / 2 }, { x: p.x + 8 + w, y: p.y + h / 2 }, { x: p.x + 8, y: p.y + h / 2 }], closed: true, fill: d.style.color, noStroke: true },
        { t: "text", at: { x: p.x + 14, y: p.y }, text, color: "#ffffff", size: d.style.fontSize, align: "left" },
      ];
    },
  },
  {
    kind: "signpost",
    label: "Signpost",
    section: "Text & Notes",
    icon: "M14 26V4M8 4h12l3 4-3 4H8z",
    clicks: 1,
    editText: true,
    defaults: TEXT_DEFAULTS,
    options: {},
    axis: "none",
    build: (d, px) => [{ t: "line", a: px[0], b: { x: px[0].x, y: px[0].y - 50 }, width: 1 }, { t: "circle", c: px[0], r: 3, fill: d.style.color }, ...bubble(d, { x: px[0].x - 10, y: px[0].y - 50 }, null, withAlpha(d.style.color, 0.15))],
  },
  {
    kind: "flag",
    label: "Flag Mark",
    section: "Text & Notes",
    icon: "M7 25V4M7 5h14l-4 5 4 5H7",
    clicks: 1,
    defaults: { color: "#f23645" },
    options: {},
    axis: "none",
    build: (d, px) => {
      const p = px[0];
      return [
        { t: "line", a: p, b: { x: p.x, y: p.y - 28 }, width: 2 },
        { t: "poly", pts: [{ x: p.x, y: p.y - 28 }, { x: p.x + 18, y: p.y - 28 }, { x: p.x + 13, y: p.y - 22 }, { x: p.x + 18, y: p.y - 16 }, { x: p.x, y: p.y - 16 }], closed: true, fill: d.style.color, noStroke: true },
        ...textPrim(d, { x: p.x + 22, y: p.y - 22 }, "left", "middle"),
      ];
    },
  },
  {
    kind: "comment",
    label: "Comment",
    section: "Text & Notes",
    icon: "M5 6h18v12H12l-5 5v-5H5z",
    clicks: 1,
    editText: true,
    defaults: TEXT_DEFAULTS,
    options: {},
    axis: "none",
    build: (d, px) => bubble(d, { x: px[0].x - 4, y: px[0].y - 10 }, px[0], withAlpha(d.style.color, 0.15)),
  },
  {
    kind: "pin",
    label: "Pin",
    section: "Text & Notes",
    icon: "M14 25s-7-7-7-13a7 7 0 0 1 14 0c0 6-7 13-7 13zM14 12m-2.5 0a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0",
    clicks: 1,
    defaults: { color: "#f23645" },
    options: {},
    axis: "none",
    build: (d, px) => {
      const p = px[0];
      const pts: Px[] = [];
      for (let a = Math.PI * 0.8; a <= Math.PI * 2.2; a += 0.15) pts.push({ x: p.x + 8 * Math.cos(a), y: p.y - 20 + 8 * Math.sin(a) });
      return [{ t: "poly", pts: [p, ...pts], closed: true, fill: d.style.color, noStroke: true }, { t: "circle", c: { x: p.x, y: p.y - 20 }, r: 3, fill: "#ffffff" }, ...textPrim(d, { x: p.x, y: p.y - 32 })];
    },
  },
];

export const EMOJIS = ["😀", "😂", "😍", "😎", "🤔", "😱", "😭", "😡", "👍", "👎", "👏", "🙏", "💪", "🔥", "🚀", "🌙", "⭐", "💰", "💸", "📈", "📉", "🎯", "⚠️", "❗", "❓", "✅", "❌", "🔔", "⏰", "🐂", "🐻", "💎", "🏆", "🎉", "💡", "🔒", "📌", "🏁", "↗️", "↘️"];

export const EMOJI_TOOL: ToolDef = {
  kind: "emoji",
  label: "Emoji",
  section: "Icons",
  icon: "M14 14m-10 0a10 10 0 1 0 20 0a10 10 0 1 0-20 0M10 11h.01M18 11h.01M9.5 17a5 5 0 0 0 9 0",
  clicks: 1,
  defaults: { text: "😀", fontSize: 32 },
  options: { text: false },
  axis: "none",
  build: (d, px) => [{ t: "text", at: px[0], text: d.style.text || "😀", size: d.style.fontSize, align: "center", base: "middle", color: "#000000" }],
};
