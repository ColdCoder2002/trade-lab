import { describe, expect, it } from "vitest";

import {
  nearAtmTokens,
  centre,
  closeTab,
  compact,
  expiryLabel,
  expiryLong,
  findSide,
  heat,
  heatScale,
  itm,
  oiChange,
  openTab,
  pc,
  sg,
  spotIndex,
  withLive,
  type Bar,
  type ChainRow,
  type ChartTab,
  type OptionSide,
} from "@/lib/fno/live";

function side(token: string, oi: number, extra: Partial<OptionSide> = {}): OptionSide {
  return {
    token,
    symbol: token,
    ltp: "100",
    prev: "90",
    change_pct: "11.11",
    oi,
    volume: 0,
    bid: null,
    ask: null,
    iv: 12,
    delta: 0.5,
    gamma: 0.001,
    theta: -10,
    vega: 12,
    ...extra,
  };
}

const ROWS: ChainRow[] = [
  { strike: "25800.00", ce: side("c1", 100), pe: side("p1", 900) },
  { strike: "25850.00", ce: side("c2", 400, { iv: 10 }), pe: side("p2", 500, { iv: 14 }) },
  { strike: "25900.00", ce: side("c3", 1000), pe: null },
];

describe("formatting", () => {
  it("signs with a real minus and Indian grouping", () => {
    expect(sg("112.85")).toBe("+112.85");
    expect(sg(-1234567.5)).toBe("−12,34,567.50");
    expect(sg(-1500, 0)).toBe("−1,500");
    expect(pc("-0.4")).toBe("−0.40%");
    expect(pc(null)).toBe("—");
  });

  it("short Indian units", () => {
    expect(compact(12345650)).toBe("1.23Cr");
    expect(compact(456700)).toBe("4.6L");
    expect(compact(-2500)).toBe("−2.5K");
    expect(compact(650)).toBe("650");
  });

  it("expiry labels", () => {
    expect(expiryLabel("2026-12-08")).toBe("08 Dec");
    expect(expiryLong({ date: "2026-12-29", days: 27, monthly: true })).toBe("29 Dec · Monthly");
  });
});

describe("chain", () => {
  it("puts the spot line between the strikes around the price", () => {
    expect(spotIndex(ROWS, 25830)).toBe(1);
    expect(spotIndex(ROWS, 25850)).toBe(2); // on a strike: below it
    expect(spotIndex(ROWS, 25700)).toBe(0);
    expect(spotIndex(ROWS, 26000)).toBe(3);
  });

  it("in the money", () => {
    expect(itm("ce", "25800", 25830)).toBe(true);
    expect(itm("pe", "25800", 25830)).toBe(false);
    expect(itm("pe", "25850", 25830)).toBe(true);
  });

  it("OI change only when the previous OI is known", () => {
    const prev = { available: true, oi: { c1: 80, c2: 0 } };
    expect(oiChange(ROWS[0].ce, prev)).toEqual({ chg: 20, pct: 25 });
    expect(oiChange(ROWS[1].ce, prev)).toEqual({ chg: 400, pct: null });
    expect(oiChange(ROWS[2].ce, prev)).toBeNull();
    expect(oiChange(ROWS[0].ce, { available: false, oi: {} })).toBeNull();
    expect(oiChange(ROWS[0].ce, undefined)).toBeNull();
  });

  it("heat bars per mode", () => {
    const prev = { available: true, oi: { c1: 300, p1: 800 } };
    const sc = heatScale(ROWS, prev);
    expect(sc).toEqual({ maxOi: 1000, maxChg: 200, ivLo: 10, ivHi: 14 });
    expect(heat("oi", ROWS[1].ce, prev, sc)).toEqual({ width: 0.4, tone: "side" });
    expect(heat("chg", ROWS[0].ce, prev, sc)).toEqual({ width: 1, tone: "down" });
    expect(heat("chg", ROWS[0].pe, prev, sc)).toEqual({ width: 0.5, tone: "side" });
    expect(heat("iv", ROWS[1].pe, prev, sc)).toEqual({ width: 1, tone: "amber" });
    expect(heat("px", ROWS[0].ce, prev, sc).tone).toBe("up");
    expect(heat("oi", null, prev, sc).width).toBe(0);
  });

  it("finds a contract and centres on the ATM strike", () => {
    expect(findSide(ROWS, "p2")?.row.strike).toBe("25850.00");
    expect(findSide(ROWS, "zz")).toBeNull();
    expect(centre(25893.25, 50)).toBe(25900);
    expect(centre(25874, 50)).toBe(25850);
  });
});

describe("chart tabs", () => {
  const idx: ChartTab = { kind: "index" };
  const opt = (token: string): ChartTab => ({ kind: "option", token, strike: "25900", side: "ce", expiry: "2026-12-08" });

  it("opens, switches and keeps at most 6", () => {
    let st: { tabs: ChartTab[]; active: number } = { tabs: [idx], active: 0 };
    for (const t of ["a", "b", "c", "d", "e"]) st = openTab(st.tabs, opt(t));
    expect(st.tabs).toHaveLength(6);
    expect(openTab(st.tabs, opt("b")).active).toBe(2);
    st = openTab(st.tabs, opt("f"));
    expect(st.tabs.map((t) => (t.kind === "index" ? "N" : t.token))).toEqual(["N", "b", "c", "d", "e", "f"]);
    expect(st.active).toBe(5);
  });

  it("closes, never the Nifty tab", () => {
    const tabs = [idx, opt("a"), opt("b")];
    expect(closeTab(tabs, 2, 1)).toEqual({ tabs: [idx, opt("b")], active: 1 });
    expect(closeTab(tabs, 0, 2).active).toBe(0);
    expect(closeTab(tabs, 1, 0).tabs).toHaveLength(3);
  });
});

describe("live candles", () => {
  const t0 = 1764646500; // a 5-minute boundary
  const bars: Bar[] = [{ t: t0, o: 100, h: 105, l: 99, c: 104, v: 10 }];

  it("updates the current candle", () => {
    const r = withLive(bars, 107, t0 + 120);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ o: 100, h: 107, l: 99, c: 107 });
    expect(withLive(bars, 98, t0 + 299)[0]).toMatchObject({ l: 98, c: 98 });
  });

  it("starts the next candle at the boundary", () => {
    const r = withLive(bars, 106, t0 + 300 + 4);
    expect(r).toHaveLength(2);
    expect(r[1]).toEqual({ t: t0 + 300, o: 106, h: 106, l: 106, c: 106, v: 0 });
  });

  it("leaves old or empty data alone", () => {
    expect(withLive(bars, 106, t0 + 24 * 3600)).toBe(bars);
    expect(withLive([], 106, t0)).toEqual([]);
    expect(withLive(bars, 0, t0)).toBe(bars);
  });
});

describe("nearAtmTokens", () => {
  const side = (token: string) => ({ token }) as never;
  const rows = ["100", "150", "200", "250", "300"].map((k) => ({ strike: k, ce: side(`c${k}`), pe: k === "300" ? null : side(`p${k}`) }));

  it("starts at the ATM strike and goes outwards, call before put", () => {
    expect(nearAtmTokens(rows, "200", 1)).toEqual(["c200", "p200", "c150", "p150", "c250", "p250"]);
  });

  it("skips missing strikes and sides", () => {
    expect(nearAtmTokens(rows, "300", 1)).toEqual(["c300", "c250", "p250"]);
    expect(nearAtmTokens(rows, null)).toEqual([]);
  });
});
