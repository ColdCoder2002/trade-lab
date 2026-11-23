import { describe, expect, it } from "vitest";

import { parseColor, toCss, withAlpha } from "@/lib/color";
import {
  aroon,
  cci,
  cmf,
  dmi,
  hma,
  momentum,
  obv,
  psar,
  roc,
  smaN,
  stochastic,
  williamsR,
  wma,
  yearRange,
  type Bar,
} from "@/lib/indicators/indicators";
import {
  STUDY_DEFS,
  defById,
  intervalGroup,
  newInstance,
  sanitize,
  searchStudies,
  studyTitle,
} from "@/lib/indicators/studies";

const DAY = 86400;
function makeBars(n: number): Bar[] {
  return Array.from({ length: n }, (_, i) => {
    const c = 100 + 10 * Math.sin(i / 5) + i * 0.1;
    return { time: 1_700_000_000 + i * DAY, open: c - 1, high: c + 2, low: c - 2, close: c, volume: 1000 + i };
  });
}
const bar = (high: number, low: number, close: number, volume = 100, i = 0): Bar => ({
  time: i * DAY,
  open: close,
  high,
  low,
  close,
  volume,
});

describe("more indicators (hand-checked)", () => {
  it("wma weights recent values more", () => {
    // (1*1 + 2*2 + 3*3) / 6 = 14/6
    expect(wma([1, 2, 3], 3)[2]).toBeCloseTo(14 / 6);
    expect(smaN([null, 2, 4], 2)).toEqual([null, null, 3]);
  });

  it("hma has the right warm-up", () => {
    const out = hma(Array.from({ length: 20 }, (_, i) => i), 9);
    // wma(9) ready at 8, then wma(3) of the diff -> first value at 10; a straight line stays on the line
    expect(out[9]).toBeNull();
    expect(out[10]).toBeCloseTo(10);
  });

  it("stochastic and williams %R from the range", () => {
    const bars = [bar(10, 0, 5), bar(10, 0, 10), bar(10, 0, 0)];
    expect(stochastic(bars, 3, 1, 1).k).toEqual([null, null, 0]);
    expect(williamsR(bars, 2)).toEqual([null, 0, -100]);
  });

  it("cci uses mean deviation", () => {
    // window 1,2,3: mean 2, md 2/3 -> (3-2)/(0.015*2/3) = 100
    expect(cci([1, 2, 3], 3)[2]).toBeCloseTo(100);
  });

  it("obv, roc, momentum", () => {
    const bars = [bar(11, 9, 10, 100), bar(12, 10, 11, 50), bar(11, 9, 10, 30), bar(11, 9, 10, 20)];
    expect(obv(bars)).toEqual([0, 50, 20, 20]);
    expect(roc([10, 11, 12], 2)).toEqual([null, null, 20]);
    expect(momentum([10, 11, 13], 1)).toEqual([null, 1, 2]);
  });

  it("aroon counts bars since the high / low", () => {
    const bars = [bar(5, 1, 3), bar(9, 2, 5), bar(6, 3, 4)];
    const a = aroon(bars, 2);
    // high at i=1 (1 bar ago) -> 100*(2-1)/2 = 50; low at i=0 (2 bars ago) -> 0
    expect(a.up[2]).toBe(50);
    expect(a.down[2]).toBe(0);
  });

  it("cmf is +1 when every close is at the high", () => {
    const bars = [bar(10, 8, 10, 100), bar(12, 9, 12, 300)];
    expect(cmf(bars, 2)[1]).toBe(1);
  });

  it("psar starts under price in an uptrend and flips on a break", () => {
    const bars = [bar(10, 9, 9.5), bar(11, 10, 10.5), bar(12, 11, 11.5), bar(13, 12, 12.5), bar(9, 5, 6)];
    const s = psar(bars);
    expect(s[1]).toBe(9); // first low
    expect(s[2]!).toBeLessThan(11);
    expect(s[4]).toBe(13); // flips to the extreme high
  });

  it("dmi stays within 0-100", () => {
    const d = dmi(makeBars(80));
    for (const v of [...d.plus, ...d.minus, ...d.adx]) if (v !== null) expect(v).toBeGreaterThanOrEqual(0);
    for (const v of d.adx) if (v !== null) expect(v).toBeLessThanOrEqual(100);
  });

  it("52-week range uses the last 365 days only", () => {
    const bars = [bar(50, 1, 10, 1, 0), bar(20, 5, 10, 1, 200), bar(15, 8, 10, 1, 400)];
    const r = yearRange(bars);
    expect(r.hi).toEqual([50, 50, 20]);
    expect(r.lo).toEqual([1, 1, 5]);
  });
});

describe("study catalogue", () => {
  const bars = makeBars(300);

  it.each(STUDY_DEFS.map((d) => [d.name, d] as const))("%s computes every plot for every bar", (_, def) => {
    const inst = newInstance(def);
    const out = def.compute(bars, inst.inputs);
    for (const p of def.plots) {
      expect(out[p.key]).toHaveLength(bars.length);
      expect(out[p.key].some((v) => v !== null && Number.isFinite(v))).toBe(true);
    }
    for (const i of def.inputs) {
      if (i.type === "int" || i.type === "float") {
        expect(i.default).toBeGreaterThanOrEqual(i.min);
        expect(i.default).toBeLessThanOrEqual(i.max);
      }
    }
  });

  it("has unique ids and is alphabetical", () => {
    expect(new Set(STUDY_DEFS.map((d) => d.id)).size).toBe(STUDY_DEFS.length);
    const names = STUDY_DEFS.map((d) => d.name);
    expect([...names].sort((a, b) => a.localeCompare(b))).toEqual(names);
    expect(STUDY_DEFS.length).toBeGreaterThanOrEqual(30);
  });

  it("searches like TradingView (initials and substrings)", () => {
    const names = searchStudies("RS").map((r) => r.def.name);
    expect(names[0]).toBe("Relative Strength Index");
    expect(names).toContain("Stochastic RSI");
    const rsi = searchStudies("rs").find((r) => r.def.id === "rsi");
    expect(rsi?.hits).toEqual([0, 9]); // R and S of "Relative Strength"
    expect(searchStudies("boll").map((r) => r.def.id)).toEqual(expect.arrayContaining(["bb", "bbpct", "bbw"]));
    expect(searchStudies("zzzz")).toEqual([]);
    expect(searchStudies("")).toHaveLength(STUDY_DEFS.length);
  });

  it("titles hide the default source", () => {
    const rsi = newInstance(defById("rsi")!);
    expect(studyTitle(rsi)).toBe("RSI 14 SMA 14");
    expect(studyTitle({ ...rsi, inputs: { ...rsi.inputs, maType: "None", source: "hl2" } })).toBe("RSI 14 hl2 None");
  });

  it("sanitize clamps stored values and drops unknown indicators", () => {
    const rsi = newInstance(defById("rsi")!);
    const bad = {
      ...rsi,
      inputs: { length: 99999, source: "evil", maType: "XYZ", maLength: 3.7 },
      plots: { rsi: { visible: false, color: "javascript:alert(1)", width: 9, line: "zigzag" } },
    };
    const s = sanitize(bad)!;
    expect(s.inputs.length).toBe(500);
    expect(s.inputs.source).toBe("close");
    expect(s.inputs.maType).toBe("SMA");
    expect(s.inputs.maLength).toBe(4);
    expect(s.plots.rsi).toMatchObject({ visible: false, color: "#7e57c2", width: 1, line: "solid" });
    expect(sanitize({ def: "nope" })).toBeNull();
    expect(sanitize("x")).toBeNull();
  });

  it("levels keep their line style and width, with safe fallbacks", () => {
    const rsi = newInstance(defById("rsi")!);
    expect(rsi.levels.upper).toMatchObject({ value: 70, width: 1, line: "dashed" });
    const s = sanitize({ ...rsi, levels: { upper: { visible: true, value: 75, color: "#ff0000", width: 3, line: "dotted" }, lower: { width: 9, line: "zigzag" } } })!;
    expect(s.levels.upper).toMatchObject({ value: 75, width: 3, line: "dotted" });
    expect(s.levels.lower).toMatchObject({ value: 30, width: 1, line: "dashed" });
  });

  it("VWAP starts hidden on daily and higher candles", () => {
    const v = newInstance(defById("vwap")!);
    expect(v.show).toEqual({ minutes: true, hours: true, days: false, weeks: false, months: false });
  });

  it("maps intervals to visibility groups", () => {
    expect(["15m", "1h", "4h", "1d", "1w", "1mo"].map(intervalGroup)).toEqual(["minutes", "hours", "hours", "days", "weeks", "months"]);
  });
});

describe("colours", () => {
  it("parses hex and rgba and keeps opacity", () => {
    expect(parseColor("#2962ff")).toEqual({ r: 41, g: 98, b: 255, a: 1 });
    expect(parseColor("rgba(34, 197, 94, 0.35)")).toEqual({ r: 34, g: 197, b: 94, a: 0.35 });
    expect(toCss({ r: 255, g: 0, b: 0, a: 1 })).toBe("#ff0000");
    expect(withAlpha("#ff0000", 0.5)).toBe("rgba(255,0,0,0.5)");
  });
});
