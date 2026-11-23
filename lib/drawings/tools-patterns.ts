/** Gann tools, chart patterns, Elliott waves and cycles. */

import type { Px } from "@/lib/drawings/geometry";
import { bandFill, c, fillOf, levelsOf, lv, mid, type ToolDef } from "@/lib/drawings/kit";
import type { Prim } from "@/lib/drawings/prims";
import type { Drawing } from "@/lib/drawings/types";

// ---- Gann ----

const GANN = [lv(0, "#787b86"), lv(0.25, "#ff9800"), lv(0.382, "#4caf50"), lv(0.5, "#089981"), lv(0.618, "#00bcd4"), lv(0.75, "#2962ff"), lv(1, "#787b86")];

function gannGrid(d: Drawing, a: Px, b: Px, arcs: boolean): Prim[] {
  const out: Prim[] = [];
  const levels = levelsOf(d, GANN);
  levels.forEach((l, i) => {
    const y = a.y + (b.y - a.y) * l.value;
    const x = a.x + (b.x - a.x) * l.value;
    if (i > 0) {
      const py = a.y + (b.y - a.y) * levels[i - 1].value;
      out.push({ t: "rect", x: Math.min(a.x, b.x), y: py, w: Math.abs(b.x - a.x), h: y - py, fill: bandFill(l.color, d) ?? "transparent" });
    }
    out.push({ t: "line", a: { x: a.x, y }, b: { x: b.x, y }, color: l.color, width: 1 }, { t: "line", a: { x, y: a.y }, b: { x, y: b.y }, color: l.color, width: 1 });
    if (d.style.labels) out.push({ t: "text", at: { x: Math.min(a.x, b.x) - 4, y }, text: `${l.value}`, color: l.color, size: 11, align: "right" });
  });
  out.push({ t: "line", a, b, width: 1 }, { t: "line", a: { x: a.x, y: b.y }, b: { x: b.x, y: a.y }, width: 1 });
  if (arcs) {
    const rx = Math.abs(b.x - a.x);
    const ry = Math.abs(b.y - a.y);
    for (const k of [0.5, 1]) out.push({ t: "ellipse", c: a, rx: rx * k, ry: ry * k, width: 1, color: "#9c27b0" });
  }
  return out;
}

const GANN_FAN = [
  [1 / 8, "1/8", "#ff9800"],
  [1 / 4, "1/4", "#4caf50"],
  [1 / 3, "1/3", "#089981"],
  [1 / 2, "1/2", "#00bcd4"],
  [1, "1/1", "#2962ff"],
  [2, "2/1", "#00bcd4"],
  [3, "3/1", "#089981"],
  [4, "4/1", "#4caf50"],
  [8, "8/1", "#ff9800"],
] as const;

export const GANN_TOOLS: ToolDef[] = [
  {
    kind: "gannbox",
    label: "Gann Box",
    section: "Gann",
    icon: `M4 4h20v20H4zM4 14h20M14 4v20M4 4l20 20`,
    clicks: 2,
    options: { levels: GANN, labels: true, fill: true },
    axis: "none",
    build: (d, px) => gannGrid(d, px[0], px[1], false),
  },
  {
    kind: "gannsqfixed",
    label: "Gann Square Fixed",
    section: "Gann",
    icon: `M4 4h20v20H4zM4 4l20 20M24 4L4 24M4 24a20 20 0 0 1 20-20`,
    clicks: 2,
    options: { levels: GANN, labels: true, fill: true },
    axis: "none",
    build: (d, px) => {
      // Fixed 1:1 on screen: side from the horizontal distance.
      const side = Math.abs(px[1].x - px[0].x);
      const b = { x: px[1].x, y: px[0].y + Math.sign(px[1].y - px[0].y || -1) * side };
      return gannGrid(d, px[0], b, true);
    },
  },
  {
    kind: "gannsquare",
    label: "Gann Square",
    section: "Gann",
    icon: `M4 4h20v20H4zM4 4l20 20M24 4L4 24M4 24a20 20 0 0 1 20-20M4 24a10 10 0 0 1 10-10`,
    clicks: 2,
    options: { levels: GANN, labels: true, fill: true },
    axis: "none",
    build: (d, px) => gannGrid(d, px[0], px[1], true),
  },
  {
    kind: "gannfan",
    label: "Gann Fan",
    section: "Gann",
    icon: `M4 24L24 4M4 24L24 14M4 24L14 4M4 24H24M4 24V4${c(4, 24)}`,
    clicks: 2,
    options: { labels: true },
    axis: "none",
    build: (d, px) => {
      const [a, b] = px;
      const out: Prim[] = [];
      for (const [r, name, color] of GANN_FAN) {
        const target = r <= 1 ? { x: b.x, y: a.y + (b.y - a.y) * r } : { x: a.x + (b.x - a.x) / r, y: b.y };
        out.push({ t: "line", a, b: target, eb: true, color, width: 1 });
        if (d.style.labels) out.push({ t: "text", at: target, text: name, color, size: 11, align: "left", base: "bottom" });
      }
      return out;
    },
  },
];

// ---- Patterns ----

function labelled(d: Drawing, px: Px[], names: string[], up?: boolean[]): Prim[] {
  return px.map((p, i) => {
    const isUp = up ? up[i] : i > 0 ? p.y < px[i - 1].y : px.length > 1 && p.y < px[1].y;
    return { t: "text" as const, at: { x: p.x, y: p.y + (isUp ? -10 : 10) }, text: names[i] ?? "", color: d.style.textColor, size: 12, align: "center" as const, base: (isUp ? "bottom" : "top") as CanvasTextBaseline, bold: true };
  });
}

const ratio = (a: number, b: number) => (b === 0 ? "" : Math.abs(a / b).toFixed(3));

function ratioLine(d: Drawing, a: Px, b: Px, text: string): Prim[] {
  return [
    { t: "line", a, b, dash: "dashed", width: 1 },
    ...(d.style.labels && text ? [{ t: "text" as const, at: mid(a, b), text, color: d.style.color, size: 11, align: "center" as const, bg: "rgba(0,0,0,0.0)" }] : []),
  ];
}

function harmonic(kind: "xabcd" | "cypher", label: string): ToolDef {
  return {
    kind,
    label,
    section: "Chart Patterns",
    icon: `M3 20L9 6l6 10 5-8 5 14${c(3, 20)}${c(9, 6)}${c(15, 16)}${c(20, 8)}${c(25, 22)}`,
    clicks: 5,
    options: { fill: true, labels: true },
    axis: "none",
    build: (d, px) => {
      const [X, A, B, C, D] = px;
      const p = d.points.map((q) => q.p);
      const fill = fillOf(d);
      const out: Prim[] = [{ t: "poly", pts: px }];
      if (px.length >= 3) out.push({ t: "poly", pts: [X, A, B], closed: true, fill, noStroke: true });
      if (px.length >= 5) out.push({ t: "poly", pts: [B, C, D], closed: true, fill, noStroke: true });
      out.push(...ratioLine(d, X, B, ratio(p[2] - p[1], p[1] - p[0])));
      out.push(...ratioLine(d, A, C, ratio(p[3] - p[2], p[2] - p[1])));
      if (kind === "xabcd") {
        out.push(...ratioLine(d, B, D, ratio(p[4] - p[3], p[3] - p[2])));
        out.push(...ratioLine(d, X, D, ratio(p[4] - p[1], p[1] - p[0])));
      } else {
        out.push(...ratioLine(d, X, D, ratio(p[4] - p[3], p[3] - p[0])));
      }
      return [...out, ...labelled(d, px, ["X", "A", "B", "C", "D"])];
    },
  };
}

function wave(kind: ToolDef["kind"], label: string, clicks: number, names: string[], section = "Elliott Waves"): ToolDef {
  return {
    kind,
    label,
    section,
    icon: `M3 22l5-10 4 5 6-12 4 6 4-4${c(3, 22)}${c(8, 12)}${c(12, 17)}${c(18, 5)}`,
    clicks,
    options: {},
    axis: "none",
    build: (d, px) => [{ t: "poly", pts: px }, ...labelled(d, px, names)],
  };
}

export const PATTERN_TOOLS: ToolDef[] = [
  harmonic("xabcd", "XABCD Pattern"),
  harmonic("cypher", "Cypher Pattern"),
  {
    kind: "hs",
    label: "Head and Shoulders",
    section: "Chart Patterns",
    icon: `M2 22l4-8 4 4 4-12 4 12 4-4 4 8M6 18h16`,
    clicks: 7,
    options: { fill: true },
    axis: "none",
    build: (d, px) => {
      const out: Prim[] = [{ t: "poly", pts: px }];
      if (px.length >= 5) {
        out.push({ t: "line", a: px[2], b: px[4], ea: true, eb: true, dash: "dashed" });
        out.push({ t: "poly", pts: px.slice(1, 6), closed: true, fill: fillOf(d), noStroke: true });
      }
      return [...out, ...labelled(d, px, ["", "Left Shoulder", "", "Head", "", "Right Shoulder", ""])];
    },
  },
  {
    kind: "abcd",
    label: "ABCD Pattern",
    section: "Chart Patterns",
    icon: `M4 22L10 6l6 12 8-14${c(4, 22)}${c(10, 6)}${c(16, 18)}${c(24, 4)}`,
    clicks: 4,
    options: { labels: true },
    axis: "none",
    build: (d, px) => {
      const p = d.points.map((q) => q.p);
      return [
        { t: "poly", pts: px },
        ...ratioLine(d, px[0], px[2], ratio(p[2] - p[1], p[1] - p[0])),
        ...ratioLine(d, px[1], px[3], ratio(p[3] - p[2], p[2] - p[1])),
        ...labelled(d, px, ["A", "B", "C", "D"]),
      ];
    },
  },
  {
    kind: "trianglepat",
    label: "Triangle Pattern",
    section: "Chart Patterns",
    icon: `M3 6l6 16 5-12 4 8 6-4M3 6l21 8M9 22l15-8`,
    clicks: 4,
    options: { fill: true },
    axis: "none",
    build: (d, px) => [
      { t: "poly", pts: px },
      { t: "poly", pts: px, closed: true, fill: fillOf(d), noStroke: true },
      { t: "line", a: px[0], b: px[2], eb: true, dash: "dashed", width: 1 },
      { t: "line", a: px[1], b: px[3], eb: true, dash: "dashed", width: 1 },
      ...labelled(d, px, ["A", "B", "C", "D"]),
    ],
  },
  wave("threedrives", "Three Drives Pattern", 7, ["", "1", "", "2", "", "3", ""], "Chart Patterns"),
  wave("elliott5", "Elliott Impulse Wave (12345)", 6, ["", "(1)", "(2)", "(3)", "(4)", "(5)"]),
  wave("elliottabc", "Elliott Correction Wave (ABC)", 4, ["", "(A)", "(B)", "(C)"]),
  wave("elliotttri", "Elliott Triangle Wave (ABCDE)", 6, ["", "(A)", "(B)", "(C)", "(D)", "(E)"]),
  wave("elliottdouble", "Elliott Double Combo Wave (WXY)", 4, ["", "(W)", "(X)", "(Y)"]),
  wave("elliotttriple", "Elliott Triple Combo Wave (WXYXZ)", 6, ["", "(W)", "(X)", "(Y)", "(X)", "(Z)"]),
];

// ---- Cycles ----

export const CYCLE_TOOLS: ToolDef[] = [
  {
    kind: "cyclic",
    label: "Cyclic Lines",
    section: "Cycles",
    icon: `M4 4v20M11 4v20M18 4v20M25 4v20${c(4, 14)}${c(11, 14)}`,
    clicks: 2,
    options: {},
    axis: "none",
    build: (_, px, v) => {
      const dx = Math.abs(px[1].x - px[0].x);
      if (dx < 3) return [{ t: "line", a: { x: px[0].x, y: 0 }, b: { x: px[0].x, y: v.h } }];
      const out: Prim[] = [];
      const start = Math.min(px[0].x, px[1].x);
      for (let x = start; x <= v.w + dx; x += dx) out.push({ t: "line", a: { x, y: 0 }, b: { x, y: v.h }, width: 1 });
      return out;
    },
  },
  {
    kind: "timecycles",
    label: "Time Cycles",
    section: "Cycles",
    icon: `M2 22a5 5 0 0 1 10 0a5 5 0 0 1 10 0${c(2, 22)}${c(12, 22)}`,
    clicks: 2,
    options: { fill: true },
    axis: "none",
    build: (d, px, v) => {
      const dx = Math.abs(px[1].x - px[0].x);
      const out: Prim[] = [];
      if (dx < 3) return out;
      const start = Math.min(px[0].x, px[1].x);
      const up = px[1].y <= px[0].y;
      for (let x = start; x <= v.w + dx; x += dx) {
        out.push({ t: "arc", c: { x: x + dx / 2, y: px[0].y }, r: dx / 2, a0: up ? Math.PI : 0, a1: up ? Math.PI * 2 : Math.PI, fill: fillOf(d), width: 1 });
      }
      return out;
    },
  },
  {
    kind: "sine",
    label: "Sine Line",
    section: "Cycles",
    icon: "M2 14c3-10 6-10 9 0s6 10 9 0 6-10 6-10",
    clicks: 2,
    options: {},
    axis: "none",
    build: (_, px, v) => {
      const dx = px[1].x - px[0].x;
      if (Math.abs(dx) < 2) return [{ t: "line", a: px[0], b: px[1] }];
      const amp = (px[1].y - px[0].y) / 2;
      const cy = (px[0].y + px[1].y) / 2;
      const pts: Px[] = [];
      for (let x = 0; x <= v.w; x += 3) pts.push({ x, y: cy - amp * Math.cos((Math.PI * (x - px[0].x)) / dx) });
      return [{ t: "path", pts }];
    },
  },
];

