/** Lines: Trend Line, Ray, Info Line, Extended Line, Trend Angle, Horizontal/Vertical/Cross lines. */

import { angleDeg, dist, moveStats, span } from "@/lib/drawings/geometry";
import { arrows, c, signed, textPrim, type ToolDef } from "@/lib/drawings/kit";
import type { Prim } from "@/lib/drawings/prims";
import type { Drawing } from "@/lib/drawings/types";

const S = "Lines";

function along(d: Drawing, a: { x: number; y: number }, b: { x: number; y: number }): Prim[] {
  if (!d.style.text) return [];
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  return [{ t: "text", at: { x: mx, y: my - 6 }, text: d.style.text, color: d.style.textColor, size: d.style.fontSize, align: "center", base: "bottom" }];
}

function line2(kind: ToolDef["kind"], label: string, icon: string, ext: (d: Drawing) => [boolean, boolean], extra?: ToolDef["build"], shortcut?: string): ToolDef {
  return {
    kind,
    label,
    section: S,
    icon,
    shortcut,
    clicks: 2,
    options: { extend: kind === "trend" || kind === "info" || kind === "angle", arrows: kind === "trend" },
    axis: "none",
    build: (d, px, v) => {
      const [ea, eb] = ext(d);
      return [{ t: "line", a: px[0], b: px[1], ea, eb, ...arrows(d) }, ...along(d, px[0], px[1]), ...(extra?.(d, px, v) ?? [])];
    },
  };
}

const own = (d: Drawing): [boolean, boolean] => [d.style.extendLeft, d.style.extendRight];

export const LINE_TOOLS: ToolDef[] = [
  line2("trend", "Trend Line", `M8.5 19.5L19.5 8.5${c(7, 21)}${c(21, 7)}`, own, undefined, "Alt+T"),
  line2("ray", "Ray", `M8.5 19.5l3.9-3.9M15.6 12.4L25 3${c(7, 21)}${c(14, 14)}`, () => [false, true]),
  line2("info", "Info Line", `M8.5 17.5L17 9${c(7, 19)}${c(18.5, 7.5)}M17 18h7v5h-7z`, own, (d, px, v) => {
    const [a, b] = d.points;
    const st = moveStats(a.p, b.p, a.t, b.t, v.barsBetween(a.t, b.t));
    return [
      {
        t: "box",
        at: { x: Math.max(px[0].x, px[1].x) + 8, y: Math.max(px[0].y, px[1].y) + 8 },
        lines: [`${signed(st.change)} (${signed(st.pct)}%)`, `${st.bars} bars, ${span(st.seconds)}`, `${angleDeg(px[0], px[1]).toFixed(2)}°`],
        bg: st.change >= 0 ? "#089981" : "#f23645",
      },
    ];
  }),
  line2("extended", "Extended Line", `M3 25l6.4-6.4M12.6 15.4l2.8-2.8M18.6 9.4L25 3${c(11, 17)}${c(17, 11)}`, () => [true, true]),
  line2("angle", "Trend Angle", `M8.5 19.5L20 8${c(7, 21)}${c(21.5, 6.5)}M9 21h15M14 21a7 7 0 0 0-2-5`, own, (d, px) => {
    const [a, b] = px;
    const len = Math.max(30, Math.min(dist(a, b), 80));
    const dir = b.x >= a.x ? 1 : -1;
    const r = Math.min(30, len * 0.6);
    let end = Math.atan2(b.y - a.y, b.x - a.x);
    const base = dir > 0 ? 0 : Math.PI;
    if (dir < 0 && end < 0) end += Math.PI * 2;
    const deg = angleDeg(a, b);
    return [
      { t: "line", a, b: { x: a.x + dir * len, y: a.y }, dash: "dashed", width: 1 },
      { t: "arc", c: a, r, a0: Math.min(base, end), a1: Math.max(base, end), width: 1 },
      { t: "text", at: { x: a.x + dir * (r + 6), y: a.y + (deg >= 0 ? -10 : 10) }, text: `${deg.toFixed(2)}°`, color: d.style.color, size: 12, align: dir > 0 ? "left" : "right" },
    ];
  }),
  {
    kind: "hline",
    label: "Horizontal Line",
    section: S,
    icon: `M3 14h8.8M16.2 14H25${c(14, 14)}`,
    shortcut: "Alt+H",
    clicks: 1,
    options: { priceLabel: true },
    axis: "price",
    build: (d, px, v) => [{ t: "line", a: { x: 0, y: px[0].y }, b: { x: v.w, y: px[0].y } }, ...textPrim(d, { x: 6, y: px[0].y - 4 }, "left")],
  },
  {
    kind: "hray",
    label: "Horizontal Ray",
    section: S,
    icon: `M8.2 14H25${c(6, 14)}`,
    shortcut: "Alt+J",
    clicks: 1,
    options: { priceLabel: true },
    axis: "price",
    build: (d, px, v) => [{ t: "line", a: px[0], b: { x: Math.max(v.w, px[0].x + 1), y: px[0].y } }, ...textPrim(d, { x: px[0].x + 6, y: px[0].y - 4 }, "left")],
  },
  {
    kind: "vline",
    label: "Vertical Line",
    section: S,
    icon: `M14 3v8.8M14 16.2V25${c(14, 14)}`,
    shortcut: "Alt+V",
    clicks: 1,
    options: {},
    axis: "time",
    build: (d, px, v) => [{ t: "line", a: { x: px[0].x, y: 0 }, b: { x: px[0].x, y: v.h } }, ...textPrim(d, { x: px[0].x + 6, y: 16 }, "left")],
  },
  {
    kind: "cross",
    label: "Cross Line",
    section: S,
    icon: `M3 14h8.8M16.2 14H25M14 3v8.8M14 16.2V25${c(14, 14)}`,
    shortcut: "Alt+C",
    clicks: 1,
    options: { priceLabel: true },
    axis: "both",
    build: (_, px, v) => [
      { t: "line", a: { x: 0, y: px[0].y }, b: { x: v.w, y: px[0].y } },
      { t: "line", a: { x: px[0].x, y: 0 }, b: { x: px[0].x, y: v.h } },
    ],
  },
];
