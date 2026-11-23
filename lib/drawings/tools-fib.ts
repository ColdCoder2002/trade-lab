/** Fibonacci tools (TradingView set). */

import { dist, type Px } from "@/lib/drawings/geometry";
import { add, bandFill, c, fibLevels, FIB_RET, FIB_SHORT, FIB_TIME, levelLabel, levelsOf, lerp, sub, type ToolDef } from "@/lib/drawings/kit";
import type { Prim } from "@/lib/drawings/prims";
import type { Drawing, Level } from "@/lib/drawings/types";

const S = "Fibonacci";
const ICON = "M4 6h20M4 11h20M4 15h20M4 19h20M4 23h20";

/** Horizontal level lines between x0..x1 for prices, with bands and labels. */
function priceLevels(d: Drawing, levels: Level[], priceOf: (v: number) => number, x0: number, x1: number, v: Parameters<ToolDef["build"]>[2]): Prim[] {
  const out: Prim[] = [];
  const left = Math.min(x0, x1);
  const right = Math.max(x0, x1);
  const sorted = [...levels].sort((a, b) => a.value - b.value);
  for (let i = 0; i < sorted.length; i++) {
    const l = sorted[i];
    const p = priceOf(l.value);
    const y = v.toPx({ t: 0, p }).y;
    if (i > 0) {
      const py = v.toPx({ t: 0, p: priceOf(sorted[i - 1].value) }).y;
      out.push({ t: "rect", x: left, y: py, w: right - left, h: y - py, fill: bandFill(l.color, d) ?? "transparent" });
    }
    out.push({ t: "line", a: { x: left, y }, b: { x: right, y }, ea: d.style.extendLeft, eb: d.style.extendRight, color: l.color, width: 1 });
    const label = levelLabel(d, l.value, p, v);
    if (label) out.push({ t: "text", at: { x: left - 4, y }, text: label, color: l.color, size: 11, align: "right" });
  }
  return out;
}

const FIB_EXT_TIME = fibLevels([0, 0.382, 0.5, 0.618, 1, 1.382, 1.618, 2, 2.382, 2.618, 3, 3.618, 4.236]);
const FAN = fibLevels([0, 0.25, 0.382, 0.5, 0.618, 0.75, 1]).map((l) => (l.value === 0.25 || l.value === 0.75 ? { ...l, color: l.value === 0.25 ? "#ff9800" : "#2962ff" } : l));
const ARCS = fibLevels([0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618, 2.618, 3.618, 4.236]);

export const FIB_TOOLS: ToolDef[] = [
  {
    kind: "fibret",
    label: "Fib Retracement",
    section: S,
    icon: `${ICON}${c(6, 23)}${c(22, 6)}`,
    shortcut: "Alt+F",
    clicks: 2,
    options: { extend: true, fill: true, levels: FIB_RET, labels: true, reverse: true },
    axis: "none",
    build: (d, px, v) => {
      const [a, b] = d.points;
      const [from, to] = d.style.reverse ? [b, a] : [a, b];
      // 0 at the second point, 1 at the first (TradingView).
      const priceOf = (lvl: number) => to.p - (to.p - from.p) * lvl;
      return [{ t: "line", a: px[0], b: px[1], dash: "dashed", width: 1 }, ...priceLevels(d, levelsOf(d, FIB_RET), priceOf, px[0].x, px[1].x, v)];
    },
  },
  {
    kind: "fibext",
    label: "Trend-Based Fib Extension",
    section: S,
    icon: `${ICON}${c(5, 23)}${c(14, 8)}${c(20, 17)}`,
    clicks: 3,
    options: { extend: true, fill: true, levels: FIB_RET, labels: true },
    axis: "none",
    build: (d, px, v) => {
      const [a, b, cc] = d.points;
      const priceOf = (lvl: number) => cc.p + (b.p - a.p) * lvl;
      const w = Math.max(40, Math.abs(px[1].x - px[0].x));
      return [{ t: "poly", pts: px, dash: "dashed", width: 1 }, ...priceLevels(d, levelsOf(d, FIB_RET), priceOf, px[2].x, px[2].x + w, v)];
    },
  },
  {
    kind: "fibchannel",
    label: "Fib Channel",
    section: S,
    icon: `M4 20L20 4M8 24L24 8M6 22L22 6${c(4, 20)}${c(20, 4)}${c(8, 24)}`,
    clicks: 3,
    options: { extend: true, fill: true, levels: FIB_RET, labels: true },
    axis: "none",
    build: (d, px) => {
      const [a, b, p3] = px;
      const t = b.x === a.x ? 0 : (p3.x - a.x) / (b.x - a.x);
      const dy = p3.y - (a.y + (b.y - a.y) * t);
      const out: Prim[] = [];
      const levels = levelsOf(d, FIB_RET).sort((x, y) => x.value - y.value);
      levels.forEach((l, i) => {
        const off = { x: 0, y: dy * l.value };
        const a2 = add(a, off);
        const b2 = add(b, off);
        if (i > 0) {
          const prev = { x: 0, y: dy * levels[i - 1].value };
          out.push({ t: "poly", pts: [add(a, prev), add(b, prev), b2, a2], closed: true, fill: bandFill(l.color, d), noStroke: true });
        }
        out.push({ t: "line", a: a2, b: b2, ea: d.style.extendLeft, eb: d.style.extendRight, color: l.color, width: 1 });
        if (d.style.labels) out.push({ t: "text", at: { x: a2.x - 4, y: a2.y }, text: `${l.value}`, color: l.color, size: 11, align: "right" });
      });
      return out;
    },
  },
  {
    kind: "fibtime",
    label: "Fib Time Zone",
    section: S,
    icon: `M5 4v20M9 4v20M13 4v20M19 4v20M27 4v20${c(5, 14)}${c(9, 14)}`,
    clicks: 2,
    options: { levels: FIB_TIME, labels: true },
    axis: "none",
    build: (d, px, v) => {
      const out: Prim[] = [{ t: "line", a: px[0], b: px[1], dash: "dashed", width: 1 }];
      const dx = px[1].x - px[0].x;
      for (const l of levelsOf(d, FIB_TIME)) {
        const x = px[0].x + dx * l.value;
        out.push({ t: "line", a: { x, y: 0 }, b: { x, y: v.h }, color: l.color, width: 1 });
        if (d.style.labels) out.push({ t: "text", at: { x: x + 4, y: v.h - 12 }, text: `${l.value}`, color: l.color, size: 11 });
      }
      return out;
    },
  },
  {
    kind: "fibfan",
    label: "Fib Speed Resistance Fan",
    section: S,
    icon: `M4 24L24 4M4 24L24 10M4 24L24 16M4 24L18 4M4 24L12 4${c(4, 24)}`,
    clicks: 2,
    options: { levels: FAN, labels: true, fill: true },
    axis: "none",
    build: (d, px) => {
      const [a, b] = px;
      const out: Prim[] = [{ t: "poly", pts: [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }], closed: true, width: 1, color: "#787b86" }];
      for (const l of levelsOf(d, FAN)) {
        const py = a.y + (b.y - a.y) * l.value;
        const tx = a.x + (b.x - a.x) * l.value;
        out.push(
          { t: "line", a: { x: a.x, y: py }, b: { x: b.x, y: py }, color: l.color, width: 1, dash: "dotted" },
          { t: "line", a: { x: tx, y: a.y }, b: { x: tx, y: b.y }, color: l.color, width: 1, dash: "dotted" },
          { t: "line", a, b: { x: b.x, y: py }, eb: true, color: l.color, width: 1 },
          { t: "line", a, b: { x: tx, y: b.y }, eb: true, color: l.color, width: 1 },
        );
        if (d.style.labels) out.push({ t: "text", at: { x: b.x + 4, y: py }, text: `${l.value}`, color: l.color, size: 11 });
      }
      return out;
    },
  },
  {
    kind: "fibtrendtime",
    label: "Trend-Based Fib Time",
    section: S,
    icon: `M6 4v20M14 4v20M22 4v20${c(4, 22)}${c(10, 8)}${c(16, 18)}`,
    clicks: 3,
    options: { levels: FIB_EXT_TIME, labels: true },
    axis: "none",
    build: (d, px, v) => {
      const out: Prim[] = [{ t: "poly", pts: px, dash: "dashed", width: 1 }];
      const dx = px[1].x - px[0].x;
      for (const l of levelsOf(d, FIB_EXT_TIME)) {
        const x = px[2].x + dx * l.value;
        out.push({ t: "line", a: { x, y: 0 }, b: { x, y: v.h }, color: l.color, width: 1 });
        if (d.style.labels) out.push({ t: "text", at: { x: x + 4, y: v.h - 12 }, text: `${l.value}`, color: l.color, size: 11 });
      }
      return out;
    },
  },
  {
    kind: "fibcircles",
    label: "Fib Circles",
    section: S,
    icon: `M14 14m-10 0a10 10 0 1 0 20 0a10 10 0 1 0-20 0M14 14m-6 0a6 6 0 1 0 12 0a6 6 0 1 0-12 0${c(14, 14)}`,
    clicks: 2,
    options: { levels: ARCS, labels: true, fill: true },
    axis: "none",
    build: (d, px) => {
      const r = dist(px[0], px[1]);
      const out: Prim[] = [{ t: "line", a: px[0], b: px[1], dash: "dashed", width: 1 }];
      for (const l of levelsOf(d, ARCS)) {
        out.push({ t: "circle", c: px[0], r: r * l.value, color: l.color, width: 1 });
        if (d.style.labels) out.push({ t: "text", at: { x: px[0].x + r * l.value + 3, y: px[0].y }, text: `${l.value}`, color: l.color, size: 11 });
      }
      return out;
    },
  },
  {
    kind: "fibspiral",
    label: "Fib Spiral",
    section: S,
    icon: "M14 14a2 2 0 0 1 2 2a4 4 0 0 1-4 4a6 6 0 0 1-6-6a8 8 0 0 1 8-8a10 10 0 0 1 10 10",
    clicks: 2,
    options: { text: false },
    axis: "none",
    build: (_, px) => {
      const R = dist(px[0], px[1]);
      const base = Math.atan2(px[1].y - px[0].y, px[1].x - px[0].x);
      const phi = (1 + Math.sqrt(5)) / 2;
      const pts: Px[] = [];
      for (let th = -6 * Math.PI; th <= 2 * Math.PI; th += 0.05) {
        const r = R * phi ** ((2 * th) / Math.PI);
        if (r > 6000) break;
        pts.push({ x: px[0].x + r * Math.cos(base + th), y: px[0].y + r * Math.sin(base + th) });
      }
      return [{ t: "line", a: px[0], b: px[1], dash: "dashed", width: 1 }, { t: "path", pts }];
    },
  },
  {
    kind: "fibarcs",
    label: "Fib Speed Resistance Arcs",
    section: S,
    icon: `M4 22a10 10 0 0 1 20 0M8 22a6 6 0 0 1 12 0${c(14, 22)}${c(14, 4)}`,
    clicks: 2,
    options: { levels: ARCS, labels: true },
    axis: "none",
    build: (d, px) => {
      const r = dist(px[0], px[1]);
      const dir = Math.atan2(px[1].y - px[0].y, px[1].x - px[0].x);
      const out: Prim[] = [{ t: "line", a: px[0], b: px[1], dash: "dashed", width: 1 }];
      for (const l of levelsOf(d, ARCS)) {
        out.push({ t: "arc", c: px[0], r: r * l.value, a0: dir - Math.PI / 2, a1: dir + Math.PI / 2, color: l.color, width: 1 });
        if (d.style.labels) out.push({ t: "text", at: lerp(px[0], px[1], l.value), text: `${l.value}`, color: l.color, size: 11 });
      }
      return out;
    },
  },
  {
    kind: "fibwedge",
    label: "Fib Wedge",
    section: S,
    icon: `M4 24L24 6M4 24H24M4 24m12 0a12 12 0 0 0-3-8${c(4, 24)}`,
    clicks: 3,
    options: { levels: FIB_SHORT, labels: true, fill: true },
    axis: "none",
    build: (d, px) => {
      const [o, a, b] = px;
      const r = dist(o, a);
      let a0 = Math.atan2(a.y - o.y, a.x - o.x);
      let a1 = Math.atan2(b.y - o.y, b.x - o.x);
      if (a1 < a0) [a0, a1] = [a1, a0];
      if (a1 - a0 > Math.PI) [a0, a1] = [a1, a0 + Math.PI * 2];
      const out: Prim[] = [
        { t: "line", a: o, b: a },
        { t: "line", a: o, b: { x: o.x + r * Math.cos(Math.atan2(b.y - o.y, b.x - o.x)), y: o.y + r * Math.sin(Math.atan2(b.y - o.y, b.x - o.x)) } },
      ];
      for (const l of levelsOf(d, FIB_SHORT)) out.push({ t: "arc", c: o, r: r * l.value, a0, a1, color: l.color, width: 1 });
      return out;
    },
  },
  {
    kind: "pitchfan",
    label: "Pitchfan",
    section: S,
    icon: `M4 24L24 4M4 24L24 12M4 24L16 4M24 4L24 20${c(4, 24)}`,
    clicks: 3,
    options: { levels: FIB_SHORT, labels: true },
    axis: "none",
    build: (d, px) => {
      const [o, a, b] = px;
      const out: Prim[] = [{ t: "line", a, b }];
      const levels = [{ value: 0, color: d.style.color, visible: true }, ...levelsOf(d, FIB_SHORT)];
      for (const l of levels) {
        const target = lerp(a, b, l.value);
        out.push({ t: "line", a: o, b: target, eb: true, color: l.color, width: 1 });
      }
      const m = lerp(a, b, 0.5);
      out.push({ t: "line", a: o, b: add(o, sub(m, o)), eb: true, dash: "dashed" });
      return out;
    },
  },
];
