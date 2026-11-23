import { describe, expect, it } from "vitest";

import { PALETTE } from "../../ui/color-picker";
import { barStep, logicalToTime, timeToLogical } from "./coords";
import { angleDeg, distToLine, extend, moveStats, span } from "./geometry";
import { fromIstInput, toIstInput } from "./ist";
import { TOOLS, toolByKind, toolForShortcut, type View } from "./tools";
import { ALL_SHOWN, DEFAULT_STYLE, type Drawing } from "./types";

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
  const view: View = { w: 800, h: 400, toPx: (p) => ({ x: p.t, y: p.p }), fmtPrice: String, barsBetween: () => 1, bg: "#fff" };
  const make = (kind: Drawing["kind"], pts: [number, number][], style = {}): Drawing => ({
    id: "x",
    kind,
    points: pts.map(([t, p]) => ({ t, p })),
    style: { ...DEFAULT_STYLE, ...style },
    locked: false,
    hidden: false,
    show: ALL_SHOWN,
  });
  const hit = (d: Drawing, x: number, y: number) => toolByKind(d.kind)!.hit(d, d.points.map(view.toPx), { x, y }, view);

  it("has the 9 TradingView line tools with unique shortcuts", () => {
    expect(TOOLS.map((t) => t.label)).toEqual([
      "Trend Line",
      "Ray",
      "Info Line",
      "Extended Line",
      "Trend Angle",
      "Horizontal Line",
      "Horizontal Ray",
      "Vertical Line",
      "Cross Line",
    ]);
    const keys = TOOLS.flatMap((t) => (t.shortcut ? [t.shortcut] : []));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("hit-tests by shape", () => {
    expect(hit(make("trend", [[100, 100], [200, 100]]), 300, 100)).toBe(100);
    expect(hit(make("ray", [[100, 100], [200, 100]]), 300, 100)).toBe(0);
    expect(hit(make("extended", [[100, 100], [200, 100]]), 0, 100)).toBe(0);
    expect(hit(make("trend", [[100, 100], [200, 100]], { extendLeft: true }), 0, 100)).toBe(0);
    expect(hit(make("hline", [[100, 50]]), 700, 53)).toBe(3);
    expect(hit(make("hray", [[100, 50]]), 50, 50)).toBe(Infinity);
    expect(hit(make("vline", [[100, 50]]), 102, 390)).toBe(2);
    expect(hit(make("cross", [[100, 50]]), 300, 51)).toBe(1);
  });

  it("maps Alt shortcuts by key code", () => {
    const k = (code: string, alt = true) => toolForShortcut({ altKey: alt, ctrlKey: false, metaKey: false, code });
    expect(k("KeyT")).toBe("trend");
    expect(k("KeyH")).toBe("hline");
    expect(k("KeyT", false)).toBeNull();
    expect(k("KeyQ")).toBeNull();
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
