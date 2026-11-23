import { describe, expect, it } from "vitest";

import { PALETTE } from "@/components/common/color-picker";
import { barStep, logicalToTime, timeToLogical } from "@/lib/drawings/coords";
import { angleDeg, distToLine, extend, moveStats, span } from "@/lib/drawings/geometry";
import { fromIstInput, toIstInput } from "@/lib/drawings/ist";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { hitPrims } from "@/lib/drawings/prims";
import { TOOLS, toolByKind, toolForShortcut, type View } from "@/lib/drawings/tools";
import { ALL_SHOWN, DEFAULT_STYLE, KINDS, type Drawing, type DrawingKind } from "@/lib/drawings/types";

const DAY = 86400;
const times = [0, DAY, 2 * DAY, 5 * DAY, 6 * DAY]; // a weekend gap after day 2

describe("time <-> bar position", () => {
  it("uses the typical step", () => {
    expect(barStep(times)).toBe(DAY);
    expect(barStep([])).toBe(DAY);
  });

  it("is exact on bars, interpolates inside and extrapolates outside", () => {
    expect(timeToLogical(times, 2 * DAY, DAY)).toBe(2);
    expect(timeToLogical(times, 3.5 * DAY, DAY)).toBe(2.5); // halfway through the gap
    expect(timeToLogical(times, 8 * DAY, DAY)).toBe(6); // two bars into the future
    expect(timeToLogical(times, -DAY, DAY)).toBe(-1);
  });

  it("round-trips", () => {
    for (const l of [-3, 0, 1.5, 2.5, 4, 9]) expect(timeToLogical(times, logicalToTime(times, l, DAY), DAY)).toBeCloseTo(l);
  });
});

describe("geometry", () => {
  const a = { x: 0, y: 0 };
  const b = { x: 10, y: 0 };
  it("measures distance to segment, ray and line", () => {
    expect(distToLine({ x: 5, y: 3 }, a, b)).toBe(3);
    expect(distToLine({ x: 20, y: 0 }, a, b)).toBe(10);
    expect(distToLine({ x: 20, y: 0 }, a, b, false, true)).toBe(0);
    expect(distToLine({ x: -20, y: 4 }, a, b, true, false)).toBe(4);
  });

  it("extends lines past the screen", () => {
    const [, far] = extend(a, b, false, true, 100);
    expect(far.x).toBeGreaterThan(300);
  });

  it("angles go up positive (screen y is down)", () => {
    expect(angleDeg({ x: 0, y: 10 }, { x: 10, y: 0 })).toBeCloseTo(45);
    expect(angleDeg({ x: 0, y: 0 }, { x: 10, y: 10 })).toBeCloseTo(-45);
  });

  it("info line stats", () => {
    expect(moveStats(100, 112.5, 0, 3 * DAY, 3)).toEqual({ change: 12.5, pct: 12.5, bars: 3, seconds: 3 * DAY });
    expect(span(9 * DAY)).toBe("1w 2d");
    expect(span(26 * 3600)).toBe("1d 2h");
    expect(span(45 * 60)).toBe("45m");
  });
});

describe("tools", () => {
  const N = 60;
  const bars = {
    times: Array.from({ length: N }, (_, i) => i * DAY),
    open: Array.from({ length: N }, (_, i) => 100 + i),
    high: Array.from({ length: N }, (_, i) => 102 + i),
    low: Array.from({ length: N }, (_, i) => 98 + i),
    close: Array.from({ length: N }, (_, i) => 101 + i),
    volume: Array.from({ length: N }, () => 1000),
  };
  // 10 px per bar, 1 px per rupee (y grows downwards).
  const view: View = {
    w: 800,
    h: 400,
    toPx: (p) => ({ x: (p.t / DAY) * 10, y: 400 - p.p }),
    fmtPrice: (p) => p.toFixed(2),
    fmtTime: String,
    barsBetween: (a, b) => (b - a) / DAY,
    bg: "#fff",
    bars,
    logical: (t) => t / DAY,
    xOfL: (l) => l * 10,
    priceAt: (y) => 400 - y,
  };
  const make = (kind: DrawingKind, pts: [number, number][], style = {}): Drawing => ({
    id: "x",
    kind,
    points: pts.map(([b, p]) => ({ t: b * DAY, p })),
    style: { ...DEFAULT_STYLE, ...style },
    locked: false,
    hidden: false,
    show: ALL_SHOWN,
  });
  const hit = (d: Drawing, x: number, y: number) => {
    const tool = toolByKind(d.kind)!;
    return hitPrims(tool.build(d, d.points.map(view.toPx), view), { x, y });
  };

  it("has a tool for every saved kind, plus ruler and zoom", () => {
    const saved = TOOLS.filter((t) => !t.temp).map((t) => t.kind).sort();
    expect(saved).toEqual(Object.keys(KINDS).sort());
    expect(TOOLS.filter((t) => t.temp).map((t) => t.kind)).toEqual(["measure", "zoom"]);
    expect(TOOLS.length).toBeGreaterThanOrEqual(80);
  });

  it("matches the backend point counts", () => {
    const py = readFileSync(resolve(__dirname, "../../backend/api/routes/drawings.py"), "utf8");
    const block = py.slice(py.indexOf("POINTS: dict"), py.indexOf("}  # fmt: skip"));
    const backend = Object.fromEntries([...block.matchAll(/"(\w+)": (\d+|None)/g)].map((m) => [m[1], m[2] === "None" ? null : Number(m[2])]));
    const front = Object.fromEntries(Object.entries(KINDS).map(([k, v]) => [k, typeof v === "number" ? v : null]));
    expect(backend).toEqual(front);
  });

  it.each(TOOLS.map((t) => [t.label, t] as const))("%s draws and hit-tests without errors", (_, tool) => {
    const n = typeof tool.clicks === "number" ? tool.clicks : 4;
    const pts: [number, number][] = Array.from({ length: n }, (_, i) => [10 + i * 8, 150 + (i % 2 ? 60 : 0) + i * 5]);
    let d = make(tool.kind as DrawingKind, pts);
    if (tool.complete) d = { ...d, points: tool.complete(d.points, view) };
    const prims = tool.build(d, d.points.map(view.toPx), view);
    expect(prims.length).toBeGreaterThan(0);
    expect(Number.isNaN(hitPrims(prims, { x: 200, y: 200 }))).toBe(false);
  });

  it("hit-tests lines by shape", () => {
    expect(hit(make("trend", [[10, 300], [20, 300]]), 300, 100)).toBe(100);
    expect(hit(make("ray", [[10, 300], [20, 300]]), 300, 100)).toBe(0);
    expect(hit(make("extended", [[10, 300], [20, 300]]), 0, 100)).toBe(0);
    expect(hit(make("trend", [[10, 300], [20, 300]], { extendLeft: true }), 0, 100)).toBe(0);
    expect(hit(make("hline", [[10, 350]]), 700, 53)).toBe(3);
    expect(hit(make("vline", [[10, 350]]), 102, 390)).toBe(2);
    expect(hit(make("cross", [[10, 350]]), 300, 51)).toBe(1);
  });

  it("fills shapes so clicking inside selects them", () => {
    expect(hit(make("rect", [[10, 300], [20, 200]]), 150, 150)).toBe(0);
    expect(hit(make("rect", [[10, 300], [20, 200]], { fillOn: false }), 150, 150)).toBe(50);
    expect(hit(make("circle", [[10, 300], [15, 300]]), 105, 100)).toBe(0);
  });

  it("fib retracement puts 0 at the second point and 1 at the first", () => {
    const d = make("fibret", [[10, 100], [20, 200]], { levels: [{ value: 0.5, color: "#000000", visible: true }] });
    const texts = toolByKind("fibret")!.build(d, d.points.map(view.toPx), view).flatMap((p) => (p.t === "text" ? [p.text] : []));
    expect(texts).toEqual(["0.5 (150.00)"]);
  });

  it("long position adds a 1:2 stop and reports risk/reward", () => {
    const tool = toolByKind("long")!;
    const pts = tool.complete!([{ t: 10 * DAY, p: 100 }, { t: 20 * DAY, p: 110 }], view);
    expect(pts[2]).toEqual({ t: 20 * DAY, p: 95 });
    const d = { ...make("long", [[0, 0], [0, 0], [0, 0]], { qty: 10 }), points: pts };
    const boxes = tool.build(d, pts.map(view.toPx), view).flatMap((p) => (p.t === "box" ? p.lines : []));
    expect(boxes.some((l) => l.includes("R:R 2.00"))).toBe(true);
    expect(boxes.some((l) => l.startsWith("Target: 110.00 (+10.00%) 100"))).toBe(true);
  });

  it("maps Alt shortcuts by key code", () => {
    const k = (code: string, alt = true, shiftKey = false) => toolForShortcut({ altKey: alt, ctrlKey: false, metaKey: false, shiftKey, code });
    expect(k("KeyT")).toBe("trend");
    expect(k("KeyH")).toBe("hline");
    expect(k("KeyF")).toBe("fibret");
    expect(k("KeyR", true, true)).toBe("rect");
    expect(k("KeyT", false)).toBeNull();
    expect(k("KeyQ")).toBeNull();
    const keys = TOOLS.flatMap((t) => (t.shortcut ? [t.shortcut] : []));
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("IST coordinates", () => {
  it("round-trips through the datetime input", () => {
    const t = Date.UTC(2026, 10, 20, 9, 50) / 1000; // 15:20 IST
    expect(toIstInput(t)).toBe("2026-11-20T15:20");
    expect(fromIstInput("2026-11-20T15:20")).toBe(t);
    expect(fromIstInput("bad")).toBeNull();
  });
});

describe("colour palette", () => {
  it("is a 10-column grid of unique-ish colours", () => {
    expect(PALETTE).toHaveLength(8);
    for (const row of PALETTE) expect(row).toHaveLength(10);
    expect(PALETTE[1][6]).toBe("#2962ff");
  });
});
