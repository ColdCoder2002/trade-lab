/** Projection (positions, forecast, bars pattern, ghost feed), volume-based and measurer tools. */

import { dist, moveStats, span, type Px } from "@/lib/drawings/geometry";
import { c, fillOf, signed, type ToolDef, type View } from "@/lib/drawings/kit";
import type { Prim } from "@/lib/drawings/prims";
import type { Drawing } from "@/lib/drawings/types";

const GREEN = "rgba(8,153,129,0.25)";
const RED = "rgba(242,54,69,0.25)";

const fmtQty = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 2 });

/** Long / Short position: [entry, target, stop]; target and stop share the right edge time. */
function position(kind: "long" | "short", label: string): ToolDef {
  const long = kind === "long";
  return {
    kind,
    label,
    section: "Projection",
    icon: long ? "M4 6h20M4 14h20M4 22h20M4 6v16M24 6v16M8 10l4-3 4 3" : "M4 6h20M4 14h20M4 22h20M4 6v16M24 6v16M8 18l4 3 4-3",
    clicks: 2,
    options: { qty: true, text: false },
    axis: "none",
    complete: (pts) => {
      const [e, t] = pts;
      const reward = t.p - e.p;
      const target = { t: t.t, p: reward === 0 ? e.p * (long ? 1.02 : 0.98) : t.p };
      // Default stop: half the distance on the other side (1:2 risk/reward), like TradingView.
      const stop = { t: t.t, p: e.p - (target.p - e.p) / 2 };
      return [e, target, stop];
    },
    build: (d, px, v) => {
      const [e, t, s] = d.points;
      const [pe, pt, ps] = px;
      const x0 = Math.min(pe.x, pt.x);
      const w = Math.max(20, Math.abs(pt.x - pe.x));
      const qty = d.style.qty;
      const reward = Math.abs(t.p - e.p);
      const risk = Math.abs(e.p - s.p);
      const rr = risk ? reward / risk : 0;
      const pct = (p: number) => (e.p ? ((p - e.p) / e.p) * 100 : 0);
      const last = v.bars.close.length ? v.bars.close[v.bars.close.length - 1] : e.p;
      const open = (long ? last - e.p : e.p - last) * qty;
      return [
        { t: "rect", x: x0, y: pe.y, w, h: pt.y - pe.y, fill: GREEN, hit: true },
        { t: "rect", x: x0, y: pe.y, w, h: ps.y - pe.y, fill: RED, hit: true },
        { t: "line", a: { x: x0, y: pe.y }, b: { x: x0 + w, y: pe.y }, color: "#787b86", width: 1 },
        { t: "box", at: { x: x0 + w / 2, y: pt.y + (pt.y < pe.y ? -24 : 4) }, lines: [`Target: ${v.fmtPrice(t.p)} (${signed(pct(t.p))}%) ${fmtQty(reward * qty)}`], bg: "#089981", align: "center" },
        { t: "box", at: { x: x0 + w / 2, y: ps.y + (ps.y > pe.y ? 4 : -24) }, lines: [`Stop: ${v.fmtPrice(s.p)} (${signed(pct(s.p))}%) ${fmtQty(risk * qty)}`], bg: "#f23645", align: "center" },
        { t: "box", at: { x: x0 + w / 2, y: pe.y - 10 }, lines: [`Qty ${fmtQty(qty)} · Open P&L ${signed(open)} · R:R ${rr.toFixed(2)}`], bg: open >= 0 ? "#089981" : "#f23645", align: "center" },
      ];
    },
  };
}

function bandMeasure(d: Drawing, px: Px[], v: View, mode: "price" | "date" | "both"): Prim[] {
  const [a, b] = d.points;
  const [pa, pb] = px;
  const st = moveStats(a.p, b.p, a.t, b.t, v.barsBetween(a.t, b.t));
  const up = st.change >= 0;
  const color = mode === "date" ? "#2962ff" : up ? "#2962ff" : "#f23645";
  const fill = mode === "date" ? "rgba(41,98,255,0.15)" : up ? "rgba(41,98,255,0.15)" : "rgba(242,54,69,0.15)";
  const x0 = Math.min(pa.x, pb.x);
  const x1 = Math.max(pa.x, pb.x);
  const y0 = Math.min(pa.y, pb.y);
  const y1 = Math.max(pa.y, pb.y);
  const out: Prim[] = [{ t: "rect", x: x0, y: y0, w: x1 - x0, h: y1 - y0, fill, hit: true }];
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  if (mode !== "date") out.push({ t: "line", a: { x: cx, y: pa.y }, b: { x: cx, y: pb.y }, color, width: 1, arrowB: true });
  if (mode !== "price") out.push({ t: "line", a: { x: pa.x, y: cy }, b: { x: pb.x, y: cy }, color, width: 1, arrowB: true });
  let vol = 0;
  const i0 = Math.max(0, Math.ceil(Math.min(v.logical(a.t), v.logical(b.t))));
  const i1 = Math.min(v.bars.volume.length - 1, Math.floor(Math.max(v.logical(a.t), v.logical(b.t))));
  for (let i = i0; i <= i1; i++) vol += v.bars.volume[i];
  const lines =
    mode === "price"
      ? [`${signed(st.change)} (${signed(st.pct)}%)`]
      : mode === "date"
        ? [`${st.bars} bars, ${span(st.seconds)}`, `Vol ${fmtQty(vol)}`]
        : [`${signed(st.change)} (${signed(st.pct)}%)`, `${st.bars} bars, ${span(st.seconds)}`, `Vol ${fmtQty(vol)}`];
  out.push({ t: "box", at: { x: cx, y: pb.y >= pa.y ? y1 + 6 : y0 - 6 - lines.length * 16 - 6 }, lines, bg: color, align: "center" });
  return out;
}

/** Ghost candles along a series of anchors (Ghost Feed) or copied from history (Bars Pattern). */
function candle(v: View, l: number, o: number, h: number, lo: number, cl: number, alpha = 0.45): Prim[] {
  const x = v.xOfL(l);
  const w = Math.max(1, Math.abs(v.xOfL(l + 1) - x) * 0.6);
  const y = (p: number) => v.toPx({ t: 0, p }).y;
  const color = cl >= o ? `rgba(8,153,129,${alpha})` : `rgba(242,54,69,${alpha})`;
  return [
    { t: "line", a: { x, y: y(h) }, b: { x, y: y(lo) }, color, width: 1, dash: "solid" },
    { t: "rect", x: x - w / 2, y: y(Math.max(o, cl)), w, h: Math.max(1, y(Math.min(o, cl)) - y(Math.max(o, cl))), fill: color, hit: true },
  ];
}

export const PROJECTION_TOOLS: ToolDef[] = [
  position("long", "Long Position"),
  position("short", "Short Position"),
  {
    kind: "forecast",
    label: "Forecast",
    section: "Projection",
    icon: `M6 22V10M5 14h2M12 20V8M11 12h2M17 6l6 6${c(17, 6)}${c(23, 12)}`,
    clicks: 2,
    options: {},
    axis: "none",
    build: (d, px, v) => {
      const [a, b] = d.points;
      const st = moveStats(a.p, b.p, a.t, b.t, v.barsBetween(a.t, b.t));
      const color = st.change >= 0 ? "#089981" : "#f23645";
      return [
        { t: "line", a: px[0], b: px[1], color, arrowB: true },
        { t: "box", at: { x: px[1].x + 8, y: px[1].y - 26 }, lines: [`${signed(st.change)} (${signed(st.pct)}%)`, `${v.fmtTime(b.t)} · ${st.bars} bars`], bg: color },
      ];
    },
  },
  {
    kind: "barspattern",
    label: "Bars Pattern",
    section: "Projection",
    icon: "M5 8v12M4 11h2v6H4zM11 6v14M10 9h2v8h-2zM17 10v10M16 12h2v5h-2zM23 6v14",
    clicks: 3,
    options: { text: false },
    axis: "none",
    build: (d, px, v) => {
      const [a, b, at] = d.points;
      const i0 = Math.max(0, Math.round(Math.min(v.logical(a.t), v.logical(b.t))));
      const i1 = Math.min(v.bars.close.length - 1, Math.round(Math.max(v.logical(a.t), v.logical(b.t))));
      const out: Prim[] = [{ t: "line", a: px[0], b: px[1], dash: "dotted", width: 1 }];
      if (i1 < i0) return out;
      const dl = v.logical(at.t) - i0;
      const dp = at.p - v.bars.open[i0];
      const B = v.bars;
      for (let i = i0; i <= i1 && i - i0 < 500; i++) out.push(...candle(v, i + dl, B.open[i] + dp, B.high[i] + dp, B.low[i] + dp, B.close[i] + dp));
      return out;
    },
  },
  {
    kind: "ghostfeed",
    label: "Ghost Feed",
    section: "Projection",
    icon: `M4 20l6-8 6 4 8-10${c(4, 20)}${c(10, 12)}${c(16, 16)}${c(24, 6)}`,
    clicks: "multi",
    options: { text: false },
    axis: "none",
    build: (d, _px, v) => {
      const out: Prim[] = [];
      for (let k = 0; k < d.points.length - 1; k++) {
        const l0 = v.logical(d.points[k].t);
        const l1 = v.logical(d.points[k + 1].t);
        const p0 = d.points[k].p;
        const p1 = d.points[k + 1].p;
        const n = Math.max(1, Math.round(l1 - l0));
        for (let i = 0; i < n && i < 300; i++) {
          const o = p0 + ((p1 - p0) * i) / n;
          const cl = p0 + ((p1 - p0) * (i + 1)) / n;
          const wig = Math.abs(p1 - p0) / n / 2 + Math.abs(o) * 0.002;
          out.push(...candle(v, l0 + i + 1, o, Math.max(o, cl) + wig, Math.min(o, cl) - wig, cl));
        }
      }
      return out;
    },
  },
  {
    kind: "projection",
    label: "Projection",
    section: "Projection",
    icon: `M4 24L24 10M4 24L18 4M24 10a14 14 0 0 0-6-6${c(4, 24)}`,
    clicks: 3,
    options: { fill: true },
    axis: "none",
    build: (d, px) => {
      const [o, a, b] = px;
      const r = dist(o, a);
      const a0 = Math.atan2(a.y - o.y, a.x - o.x);
      let a1 = Math.atan2(b.y - o.y, b.x - o.x);
      if (a1 < a0) a1 += Math.PI * 2;
      const pts: Px[] = [o];
      for (let t = a0; t <= a1 + 1e-6; t += (a1 - a0) / 40 || 1) pts.push({ x: o.x + r * Math.cos(t), y: o.y + r * Math.sin(t) });
      return [{ t: "poly", pts, closed: true, fill: fillOf(d) }];
    },
  },
];

// ---- Volume-based ----

export const VOLUME_TOOLS: ToolDef[] = [
  {
    kind: "avwap",
    label: "Anchored VWAP",
    section: "Volume-based",
    icon: `M4 20c4-2 6-10 10-10s6 6 10 4${c(4, 20)}M8 8v8M7 10h2v4H7z`,
    clicks: 1,
    options: { text: false },
    axis: "none",
    build: (d, px, v) => {
      const B = v.bars;
      const i0 = Math.max(0, Math.ceil(v.logical(d.points[0].t) - 1e-6));
      const pts: Px[] = [];
      let pv = 0;
      let vol = 0;
      for (let i = i0; i < B.close.length; i++) {
        pv += ((B.high[i] + B.low[i] + B.close[i]) / 3) * B.volume[i];
        vol += B.volume[i];
        if (vol > 0) pts.push({ x: v.xOfL(i), y: v.toPx({ t: 0, p: pv / vol }).y });
      }
      const last = vol > 0 ? pv / vol : null;
      return [
        { t: "path", pts },
        { t: "circle", c: px[0], r: 3, fill: d.style.color },
        ...(last !== null && pts.length ? [{ t: "text" as const, at: { x: pts[pts.length - 1].x + 4, y: pts[pts.length - 1].y }, text: `VWAP ${v.fmtPrice(last)}`, color: d.style.color, size: 11 }] : []),
      ];
    },
  },
  {
    kind: "fixedvp",
    label: "Fixed Range Volume Profile",
    section: "Volume-based",
    icon: "M4 6h10M4 10h16M4 14h20M4 18h12M4 22h6M24 4v20",
    clicks: 2,
    options: { text: false },
    axis: "none",
    build: (d, px, v) => {
      const B = v.bars;
      const i0 = Math.max(0, Math.round(Math.min(v.logical(d.points[0].t), v.logical(d.points[1].t))));
      const i1 = Math.min(B.close.length - 1, Math.round(Math.max(v.logical(d.points[0].t), v.logical(d.points[1].t))));
      const x0 = Math.min(px[0].x, px[1].x);
      const x1 = Math.max(px[0].x, px[1].x);
      const out: Prim[] = [{ t: "rect", x: x0, y: 0, w: x1 - x0, h: v.h, fill: "rgba(41,98,255,0.04)", hit: true }];
      if (i1 < i0) return out;
      let lo = Infinity;
      let hi = -Infinity;
      for (let i = i0; i <= i1; i++) {
        lo = Math.min(lo, B.low[i]);
        hi = Math.max(hi, B.high[i]);
      }
      const rows = 24;
      const step = (hi - lo) / rows || 1;
      const upV = new Array<number>(rows).fill(0);
      const dnV = new Array<number>(rows).fill(0);
      for (let i = i0; i <= i1; i++) {
        const r0 = Math.max(0, Math.floor((B.low[i] - lo) / step));
        const r1 = Math.min(rows - 1, Math.floor((B.high[i] - lo) / step));
        const share = B.volume[i] / (r1 - r0 + 1);
        for (let r = r0; r <= r1; r++) (B.close[i] >= B.open[i] ? upV : dnV)[r] += share;
      }
      const tot = upV.map((u, i) => u + dnV[i]);
      const max = Math.max(...tot, 1);
      const poc = tot.indexOf(max);
      // Value area: rows around the POC holding 70% of the volume.
      const all = tot.reduce((a, b) => a + b, 0);
      let inVa = tot[poc];
      let lo2 = poc;
      let hi2 = poc;
      while (inVa < all * 0.7 && (lo2 > 0 || hi2 < rows - 1)) {
        const below = lo2 > 0 ? tot[lo2 - 1] : -1;
        const above = hi2 < rows - 1 ? tot[hi2 + 1] : -1;
        if (above >= below) inVa += tot[++hi2];
        else inVa += tot[--lo2];
      }
      const maxW = (x1 - x0) * 0.7;
      for (let r = 0; r < rows; r++) {
        const yTop = v.toPx({ t: 0, p: lo + step * (r + 1) }).y;
        const yBot = v.toPx({ t: 0, p: lo + step * r }).y;
        const h = Math.max(1, yBot - yTop - 1);
        const va = r >= lo2 && r <= hi2;
        const wu = (upV[r] / max) * maxW;
        const wd = (dnV[r] / max) * maxW;
        out.push({ t: "rect", x: x0, y: yTop, w: wu, h, fill: va ? "rgba(41,98,255,0.55)" : "rgba(41,98,255,0.25)" });
        out.push({ t: "rect", x: x0 + wu, y: yTop, w: wd, h, fill: va ? "rgba(251,192,45,0.55)" : "rgba(251,192,45,0.25)" });
      }
      const pocY = v.toPx({ t: 0, p: lo + step * (poc + 0.5) }).y;
      out.push({ t: "line", a: { x: x0, y: pocY }, b: { x: x1, y: pocY }, color: "#f23645", width: 1 });
      return out;
    },
  },
];

// ---- Measurer ----

export const MEASURE_TOOLS: ToolDef[] = [
  {
    kind: "pricerange",
    label: "Price Range",
    section: "Measurer",
    icon: "M14 4v20M10 8l4-4 4 4M10 20l4 4 4-4M6 4h16M6 24h16",
    clicks: 2,
    options: { text: false },
    axis: "none",
    build: (d, px, v) => bandMeasure(d, px, v, "price"),
  },
  {
    kind: "daterange",
    label: "Date Range",
    section: "Measurer",
    icon: "M4 14h20M8 10l-4 4 4 4M20 10l4 4-4 4M4 6v16M24 6v16",
    clicks: 2,
    options: { text: false },
    axis: "none",
    build: (d, px, v) => bandMeasure(d, px, v, "date"),
  },
  {
    kind: "dprange",
    label: "Date and Price Range",
    section: "Measurer",
    icon: "M4 4h20v20H4zM14 8v12M8 14h12",
    clicks: 2,
    options: { text: false },
    axis: "none",
    build: (d, px, v) => bandMeasure(d, px, v, "both"),
  },
  {
    kind: "measure",
    label: "Measure",
    section: "Measurer",
    icon: "M4 20L20 4l4 4L8 24zM8 16l2 2M11 13l2 2M14 10l2 2M17 7l2 2",
    clicks: 2,
    temp: "measure",
    options: { text: false },
    axis: "none",
    build: (d, px, v) => bandMeasure(d, px, v, "both"),
  },
  {
    kind: "zoom",
    label: "Zoom In",
    section: "Measurer",
    icon: "M12 12m-8 0a8 8 0 1 0 16 0a8 8 0 1 0-16 0M18 18l7 7M12 8v8M8 12h8",
    clicks: 2,
    temp: "zoom",
    options: { text: false },
    axis: "none",
    build: (_, px) => [{ t: "poly", pts: [px[0], { x: px[1].x, y: px[0].y }, px[1], { x: px[0].x, y: px[1].y }], closed: true, fill: "rgba(41,98,255,0.12)", width: 1, dash: "dashed" }],
  },
];

