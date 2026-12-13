import { describe, expect, it } from "vitest";

import type { ApiCandle, HeatCell, Quote } from "@/lib/api";
import { dayEvents, headline, heroNote, patternNote, sectorNote } from "@/lib/story";

const T0 = Date.UTC(2026, 11, 11, 3, 45) / 1000; // 09:15 IST
const bars = (closes: number[]): ApiCandle[] =>
  closes.map((c, i) => ({ t: T0 + i * 300, o: String(i ? closes[i - 1] : c), h: String(c + 1), l: String(c - 1), c: String(c), v: 0 }));
const quote = (symbol: string, pct: number, ltp = 100, name = symbol): Quote => ({
  symbol,
  name,
  kind: "INDEX",
  industry: "",
  token: "1",
  ltp: String(ltp),
  open: "0",
  high: "0",
  low: "0",
  prev_close: String(ltp / (1 + pct / 100)),
  change: "0",
  change_pct: String(pct),
});
const cell = (symbol: string, industry: string, weight: number, pct: number): HeatCell => ({ symbol, name: symbol, industry, token: "1", ltp: "100", prev_close: "100", change_pct: String(pct), weight, approx: false });

describe("dayEvents", () => {
  it("tells the open, low, the cross above the previous close, the high and the close", () => {
    // prev close 1000; opens below, dips to 990 at bar 5, turns green at bar 12, jumps, then drifts
    const closes = [998, 997, 995, 993, 992, 990, 992, 994, 996, 997, 998, 999, 1001, 1004, 1008, 1012, 1015, 1017, 1017, 1016, 1016, 1017, 1016, 1017, 1017];
    const ev = dayEvents(bars(closes), 1000, false);
    expect(ev.map((e) => e.text)).toEqual([
      "Opened −0.20% at 998",
      "Low of the day, 989",
      "Turns green",
      "High of the day, 1,018",
      "Closes 1,017 (+1.70%)",
    ]);
    expect(ev[0]).toMatchObject({ i: 0, time: "09:15" });
    expect(ev[1]).toMatchObject({ i: 5, time: "09:40" });
  });

  it("marks the sharpest half hour", () => {
    const closes = [...Array(10).fill(1000), ...[1, 2, 3, 4, 5, 6].map((k) => 1000 + k * (10 / 6)), ...Array.from({ length: 24 }, (_, k) => 1010 + (k + 1) * (5 / 24))];
    expect(dayEvents(bars(closes), 990, false).map((e) => e.text)).toEqual(["Opened +1.01% at 1,000", "Sharp rise, +1.00% in 30 min", "Closes 1,015 (+2.53%)"]);
  });

  it("says Now while the market is live and needs two bars and a previous close", () => {
    expect(dayEvents(bars([1000, 1001, 1002]), 1000, true).at(-1)?.text).toBe("Now 1,002 (+0.20%)");
    expect(dayEvents(bars([1000]), 1000, false)).toEqual([]);
    expect(dayEvents(bars([1000, 1001]), 0, false)).toEqual([]);
  });

  it("keeps at most six events and none closer than 3 bars", () => {
    const closes = Array.from({ length: 75 }, (_, i) => 1000 + Math.sin(i / 3) * 8 + i * 0.3);
    const ev = dayEvents(bars(closes), 1000, false);
    expect(ev.length).toBeLessThanOrEqual(6);
    for (let k = 1; k < ev.length; k++) expect(ev[k]!.i - ev[k - 1]!.i).toBeGreaterThanOrEqual(3);
  });
});

describe("heroNote", () => {
  const nifty = quote("NIFTY50", 0.62, 26184);
  it("names the group that did most of the move", () => {
    const cells = ["HDFCBANK", "ICICIBANK", "SBIN", "AXISBANK"].map((s) => cell(s, "Banks", 5, 1)).concat([cell("INFY", "IT", 5, -0.5), cell("RELIANCE", "Oil Gas", 8, 0.3)]);
    expect(heroNote(cells, nifty, [], "2026-12-11")).toMatch(/^banks (did the lifting|carried it) ↓$/);
  });
  it("never names a group for stocks without an industry", () => {
    const cells = ["A", "B", "C", "D", "E"].map((s) => cell(s, "", 5, 1));
    expect(heroNote(cells, nifty, [], "d")).toBeNull();
  });
  it("names one stock when it did half the move alone", () => {
    const cells = [cell("RELIANCE", "Oil Gas", 10, 3), cell("TCS", "IT", 5, 0.4), cell("SBIN", "Banks", 5, 0.4)];
    expect(heroNote(cells, nifty, [], "d")).toBe("RELIANCE alone did half of it");
  });
  it("calls a small move flat and the wording is fixed for the day", () => {
    const a = heroNote([], quote("NIFTY50", 0.05), [], "2026-12-11");
    expect(["flat day, nothing big", "a sleepy day"]).toContain(a);
    expect(heroNote([], quote("NIFTY50", 0.05), [], "2026-12-11")).toBe(a);
  });
  it("falls back to the comeback from the day's low", () => {
    const cells = [cell("A", "w", 1, 1), cell("B", "x", 1, 1), cell("C", "y", 1, 1), cell("D", "z", 1, 1)];
    expect(heroNote(cells, quote("NIFTY50", 0.4, 1010), bars([1000, 995, 1005, 1010]), "d")).toBe("strong comeback from the low");
  });
  it("says nothing without a clear story", () => {
    const cells = [cell("A", "w", 1, 1), cell("B", "x", 1, 1), cell("C", "y", 1, 1), cell("D", "z", 1, 1)];
    expect(heroNote(cells, quote("NIFTY50", 0.4, 1004), bars([1000, 1002, 1004]), "d")).toBeNull();
    expect(heroNote(cells, undefined, [], "d")).toBeNull();
  });
});

describe("sectorNote", () => {
  it("best two and the worst", () => {
    const s = [quote("NIFTYIT", -0.97), quote("NIFTYPSUBANK", 1.84), quote("NIFTYAUTO", -0.2), quote("NIFTYMETAL", 1.62)];
    expect(sectorNote(s)).toBe("PSU banks & metals ran. IT got hit.");
    expect(sectorNote([quote("NIFTYIT", -0.3), quote("NIFTYPSUBANK", 1.8), quote("NIFTYMETAL", 1.6)])).toBe("PSU banks & metals ran. IT asleep.");
  });
  it("all green, all red, one up, too few", () => {
    expect(sectorNote([quote("A", 1), quote("B", 0.2), quote("C", 0)])).toBe("everything green today");
    expect(sectorNote([quote("A", -1), quote("B", -0.2), quote("C", -0.1)])).toBe("red everywhere");
    expect(sectorNote([quote("NIFTYPHARMA", 0.4), quote("NIFTYIT", -0.2), quote("NIFTYAUTO", -0.9)])).toBe("Pharma held up. Autos got hit.");
    expect(sectorNote([quote("A", 1)])).toBeNull();
  });
});

describe("patternNote", () => {
  it("picks the best rank, then the best win rate", () => {
    expect(patternNote([{ symbol: "KEC", rank: 2, edge_win: 90 }, { symbol: "NTPC", rank: 1, edge_win: 60 }, { symbol: "SBIN", rank: 1, edge_win: 68 }])).toBe("SBIN looks the cleanest ✓");
    expect(patternNote([{ symbol: "KEC", rank: 2, edge_win: 90 }])).toBe("KEC is the only clean one");
    expect(patternNote([])).toBeNull();
  });
});

describe("headline", () => {
  const sectors = [quote("BANKNIFTY", 0.9), quote("NIFTYIT", -0.97), quote("NIFTYPHARMA", 0.1)];
  it("up day, down day, flat day", () => {
    expect(headline(quote("NIFTY50", 0.62, 26184.35), sectors)).toBe("Banks carry Nifty to 26,184 as IT slips");
    expect(headline(quote("NIFTY50", -0.8, 25900), sectors)).toBe("IT drag Nifty to 25,900; banks hold up");
    expect(headline(quote("NIFTY50", 0.05, 26000), sectors)).toBe("Nifty flat at 26,000");
    expect(headline(undefined, sectors)).toBe("The market today");
  });
});
