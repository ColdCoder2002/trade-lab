/** Channels (Parallel, Regression Trend, Flat Top/Bottom, Disjoint) and Pitchforks. */

import type { Px } from "@/lib/drawings/geometry";
import { add, bandFill, c, fillOf, levelsOf, lv, mid, sub, textPrim, type ToolDef, type View } from "@/lib/drawings/kit";
import type { Prim } from "@/lib/drawings/prims";
import type { Drawing } from "@/lib/drawings/types";

const yOnLine = (a: Px, b: Px, x: number) => (b.x === a.x ? a.y : a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x));

function ext(d: Drawing) {
  return { ea: d.style.extendLeft, eb: d.style.extendRight };
}

/** Linear regression of closes between two times, with +/- 2 standard deviations. */
export function regression(v: View, t1: number, t2: number) {
  const b = v.bars;
  const i0 = Math.max(0, Math.ceil(Math.min(v.logical(t1), v.logical(t2))));
  const i1 = Math.min(b.close.length - 1, Math.floor(Math.max(v.logical(t1), v.logical(t2))));
  const n = i1 - i0 + 1;
  if (n < 2) return null;
  let sx = 0;
  let sy = 0;
  let sxy = 0;
  let sxx = 0;
  for (let i = i0; i <= i1; i++) {
    sx += i;
    sy += b.close[i];
    sxy += i * b.close[i];
    sxx += i * i;
  }
  const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx);
  const icpt = (sy - slope * sx) / n;
  let ss = 0;
  let syy = 0;
  const mean = sy / n;
  for (let i = i0; i <= i1; i++) {
    ss += (b.close[i] - (icpt + slope * i)) ** 2;
    syy += (b.close[i] - mean) ** 2;
  }
  const sd = Math.sqrt(ss / n);
  const r = syy ? Math.sqrt(Math.max(0, 1 - ss / syy)) * Math.sign(slope || 1) : 0;
  return { i0, i1, at: (i: number) => icpt + slope * i, sd, r };
}

export const CHANNEL_TOOLS: ToolDef[] = [
  {
    kind: "parallel",
    label: "Parallel Channel",
    section: "Channels",
    icon: `M5 16L19 6M9 22L23 12${c(5, 16)}${c(19, 6)}${c(9, 22)}`,
    clicks: 3,
    options: { extend: true, fill: true },
    axis: "none",
    build: (d, px) => {
      const [a, b, p3] = px;
      const dy = p3.y - yOnLine(a, b, p3.x);
      const a2 = { x: a.x, y: a.y + dy };
      const b2 = { x: b.x, y: b.y + dy };
      return [
        { t: "poly", pts: [a, b, b2, a2], closed: true, fill: fillOf(d), noStroke: true },
        { t: "line", a, b, ...ext(d) },
        { t: "line", a: a2, b: b2, ...ext(d) },
        { t: "line", a: mid(a, a2), b: mid(b, b2), dash: "dashed", width: 1, ...ext(d) },
        ...textPrim(d, mid(a, b)),
      ];
    },
  },
  {
    kind: "regression",
    label: "Regression Trend",
    section: "Channels",
    icon: `M4 18L24 8M4 23L24 13M4 13L24 3`,
    clicks: 2,
    options: { extend: true, fill: true },
    axis: "none",
    build: (d, px, v) => {
      const r = regression(v, d.points[0].t, d.points[1].t);
      if (!r) return [{ t: "line", a: px[0], b: px[1], dash: "dashed" }];
      const x0 = v.xOfL(r.i0);
      const x1 = v.xOfL(r.i1);
      const y = (p: number) => v.toPx({ t: 0, p }).y;
      const pt = (i: number, k: number) => ({ x: i === r.i0 ? x0 : x1, y: y(r.at(i) + k * 2 * r.sd) });
      return [
        { t: "poly", pts: [pt(r.i0, 1), pt(r.i1, 1), pt(r.i1, -1), pt(r.i0, -1)], closed: true, fill: fillOf(d), noStroke: true },
        { t: "line", a: pt(r.i0, 0), b: pt(r.i1, 0), ...ext(d) },
        { t: "line", a: pt(r.i0, 1), b: pt(r.i1, 1), dash: "dashed", ...ext(d) },
        { t: "line", a: pt(r.i0, -1), b: pt(r.i1, -1), dash: "dashed", ...ext(d) },
        { t: "text", at: { x: x1 + 6, y: pt(r.i1, -1).y + 12 }, text: `r = ${r.r.toFixed(3)}`, color: d.style.color, size: 12 },
      ];
    },
  },
  {
    kind: "flattop",
    label: "Flat Top/Bottom",
    section: "Channels",
    icon: `M4 8h20M4 22L24 14${c(4, 22)}${c(24, 14)}${c(14, 8)}`,
    clicks: 3,
    options: { extend: true, fill: true },
    axis: "none",
    build: (d, px) => {
      const [a, b, p3] = px;
      const a2 = { x: a.x, y: p3.y };
      const b2 = { x: b.x, y: p3.y };
      return [
        { t: "poly", pts: [a, b, b2, a2], closed: true, fill: fillOf(d), noStroke: true },
        { t: "line", a, b, ...ext(d) },
        { t: "line", a: a2, b: b2, ...ext(d) },
      ];
    },
  },
  {
    kind: "disjoint",
    label: "Disjoint Channel",
    section: "Channels",
    icon: `M4 20L24 8M4 24L24 26${c(4, 20)}${c(24, 8)}${c(4, 24)}`,
    clicks: 3,
    options: { extend: true, fill: true },
    axis: "none",
    build: (d, px) => {
      const [a, b, p3] = px;
      // Second line starts at the third point with the mirrored slope.
      const a2 = { x: a.x, y: p3.y };
      const b2 = { x: b.x, y: p3.y - (b.y - a.y) };
      return [
        { t: "poly", pts: [a, b, b2, a2], closed: true, fill: fillOf(d), noStroke: true },
        { t: "line", a, b, ...ext(d) },
        { t: "line", a: a2, b: b2, ...ext(d) },
      ];
    },
  },
];

const FORK_LEVELS = [lv(0.25, "#ff9800", false), lv(0.382, "#4caf50", false), lv(0.5, "#00bcd4"), lv(0.618, "#089981", false), lv(0.75, "#2962ff", false), lv(1, "#2962ff"), lv(1.5, "#9c27b0", false), lv(2, "#f23645", false)];

function fork(kind: ToolDef["kind"], label: string, start: (p1: Px, p2: Px, p3: Px) => Px): ToolDef {
  return {
    kind,
    label,
    section: "Pitchforks",
    icon: `M4 22L22 6M10 26L26 12M2 16L16 2${c(4, 22)}${c(16, 4)}${c(24, 12)}`,
    clicks: 3,
    options: { fill: true, levels: FORK_LEVELS, labels: true },
    axis: "none",
    build: (d, px) => {
      const [p1, p2, p3] = px;
      const m = mid(p2, p3);
      const s = start(p1, p2, p3);
      const dir = sub(m, s);
      const out: Prim[] = [
        { t: "line", a: p1, b: s, dash: "dashed", width: 1 },
        { t: "line", a: p2, b: p3 },
        { t: "line", a: s, b: m, eb: true },
      ];
      const levels = levelsOf(d, FORK_LEVELS).sort((x, y) => x.value - y.value);
      let prevUp = m;
      let prevDn = m;
      for (const l of levels) {
        const up = add(m, { x: (p2.x - m.x) * l.value, y: (p2.y - m.y) * l.value });
        const dn = add(m, { x: (p3.x - m.x) * l.value, y: (p3.y - m.y) * l.value });
        const far = (p: Px) => add(p, { x: dir.x * 50, y: dir.y * 50 });
        out.push(
          { t: "poly", pts: [prevUp, up, far(up), far(prevUp)], closed: true, fill: bandFill(l.color, d), noStroke: true },
          { t: "poly", pts: [prevDn, dn, far(dn), far(prevDn)], closed: true, fill: bandFill(l.color, d), noStroke: true },
          { t: "line", a: up, b: add(up, dir), eb: true, color: l.color, width: 1 },
          { t: "line", a: dn, b: add(dn, dir), eb: true, color: l.color, width: 1 },
        );
        prevUp = up;
        prevDn = dn;
      }
      return out;
    },
  };
}

export const PITCHFORK_TOOLS: ToolDef[] = [
  fork("pitchfork", "Pitchfork", (p1) => p1),
  fork("schiff", "Schiff Pitchfork", (p1, p2) => mid(p1, p2)),
  fork("mschiff", "Modified Schiff Pitchfork", (p1, p2) => ({ x: p1.x, y: (p1.y + p2.y) / 2 })),
  fork("insidefork", "Inside Pitchfork", (p1, p2, p3) => mid(p1, mid(p2, p3))),
];
