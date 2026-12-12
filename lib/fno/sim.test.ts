import { describe, expect, it } from "vitest";

import {
  clockLabel,
  group,
  premium,
  SimDay,
  spotAt,
  step,
  tickRound,
  timeOnDay,
  type SimPayload,
} from "./sim";

// Golden values shared with tests/fno/sim/test_pricing.py (the wallet fills at these).
const M = [1767584700, 2600000, 2601250, 2599025, 2599500]; // 5 Jan 2026 09:15, falling
const E = "2026-01-06";

describe("simulator pricing (same as the server)", () => {
  it("walks a falling minute high first", () => {
    expect(
      [0, 10, 20, 30, 40, 50, 60].map((s) => Number(spotAt(M, s).toFixed(4))),
    ).toEqual([
      26000, 26006.25, 26012.5, 26001.375, 25990.25, 25992.625, 25995,
    ]);
  });
  it("walks a rising minute low first", () => {
    expect(
      [0, 20, 40, 60, 99].map((s) => spotAt([0, 10000, 11000, 9500, 10500], s)),
    ).toEqual([100, 95, 110, 105, 105]);
  });
  it("prices like Black-Scholes on the server", () => {
    expect(premium(26000, 26000, E, M[0], 0.12, 0.065, true)).toBe(76.1);
    expect(premium(26000, 26000, E, M[0], 0.12, 0.065, false)).toBe(70.25);
    expect(premium(26010, 26300, E, 1767598200, 0.15, 0.065, true)).toBe(9.4);
    expect(premium(25800, 26300, E, 1767598200, 0.15, 0.065, true)).toBe(0.8);
  });
  it("rounds to the tick, at least one", () => {
    expect([0.01, 12.024, 12.025, 12.076].map(tickRound)).toEqual([
      0.05, 12, 12.05, 12.1,
    ]);
  });
});

const OPEN = 1767584700;

function payload(): SimPayload {
  const minutes = Array.from({ length: 375 }, (_, i) => {
    const o = 2600000 + i * 100;
    return [OPEN + 60 * i, o, o + 300, o - 300, o + 100];
  });
  return {
    v: 1,
    day: "2026-01-05",
    underlying: "NIFTY",
    label: "Nifty 50",
    index_token: "99926000",
    vix_token: "99926017",
    rate: 0.065,
    open_ts: OPEN,
    close_ts: OPEN + 22500,
    square_off_ts: OPEN + 21600,
    expiry: E,
    lot_size: 65,
    step: 50,
    estimated: true,
    spot_prev: 2590000,
    minutes,
    history: [[OPEN - 86400 * 3, 2590000, 2591000, 2589000, 2590000, 0]],
    vix_prev: 1200,
    vix: [[OPEN, 1200, 1210, 1190, 1260]],
    future: null,
    iv: minutes.map(() => 0.12),
    options: [25900, 25950, 26000, 26050, 26100].flatMap((k) =>
      (["CE", "PE"] as const).map((opt) => ({
        token: `S260106${opt[0]}${k}`,
        symbol: `NIFTY${k}${opt}`,
        strike: k,
        opt,
        real: false,
        prev: 5000,
        iv: null,
        oi: null,
      })),
    ),
    levels: [
      {
        at: OPEN,
        session: "2026-01-05",
        levels: [{ kind: "PDH", price: "25910.00" }],
        cpr: null,
        day: { kind: "FORMING", reasons: [] },
      },
      {
        at: OPEN + 900,
        session: "2026-01-05",
        levels: [{ kind: "ORH", price: "26020.00" }],
        cpr: null,
        day: { kind: "RANGE", reasons: ["x"] },
      },
    ],
  };
}

describe("SimDay", () => {
  const d = new SimDay(payload());

  it("bhavcopy days: premiums stay inside the real low / high", () => {
    const p = payload();
    const ce = p.options.find((o) => o.token === "S260106C26000")!;
    const free = premium(
      spotAt(p.minutes[0], 0),
      26000,
      E,
      OPEN,
      0.12,
      0.065,
      true,
    );
    ce.hl = [Math.round((free + 20) * 100), Math.round((free + 40) * 100)];
    const b = new SimDay(p);
    expect(b.optionPrice(ce.token, OPEN)).toBe(free + 20);
    const chart = b.optionChart(ce.token, OPEN + 3600)!;
    for (const c of chart.candles) {
      expect(Number(c.l)).toBeGreaterThanOrEqual(free + 20 - 1e-9);
      expect(Number(c.h)).toBeLessThanOrEqual(free + 40 + 1e-9);
    }
  });

  it("prices an option at the replayed time", () => {
    const at = OPEN + 90; // 30 s into the second minute
    const spot = spotAt(payload().minutes[1], 30);
    expect(d.spot(at)).toBe(spot);
    expect(d.optionPrice("S260106C26000", at)).toBe(
      premium(spot, 26000, E, OPEN + 60, 0.12, 0.065, true),
    );
    expect(d.optionPrice("nope", at)).toBeNull();
  });

  it("builds the live snapshot: ATM chain with IV and Greeks", () => {
    const s = d.snapshot(OPEN + 600);
    expect(s.rows.map((r) => r.strike)).toEqual([
      "25900.00",
      "25950.00",
      "26000.00",
      "26050.00",
      "26100.00",
    ]);
    expect(s.atm).toBe("26000.00");
    const ce = s.rows[2].ce!;
    expect(ce.iv).toBeCloseTo(12, 0);
    expect(ce.delta).toBeGreaterThan(0.3);
    expect(s.spot.prev).toBe("25900.00");
    expect(s.vix?.ltp).toBe("12.60"); // that 5-minute candle has closed
    expect(d.snapshot(OPEN + 120).vix?.ltp).toBe("12.24"); // eased 12.00 -> 12.60 inside it
    expect(s.time_ist).toBe(clockLabel(OPEN + 600));
  });

  it("shows the levels known at that time", () => {
    expect(d.levels(OPEN - 1)).toBeUndefined();
    expect(d.levels(OPEN + 899)?.levels[0].kind).toBe("PDH");
    expect(d.levels(OPEN + 900)?.day.kind).toBe("RANGE");
  });

  it("draws index candles only up to now, the current one half formed", () => {
    const c = d.indexCandles(OPEN + 330, 300); // 09:20:30
    expect(c.at(-1)?.t).toBe(OPEN + 300);
    expect(c.at(-2)?.t).toBe(OPEN);
    expect(Number(c.at(-1)?.c)).toBe(d.spot(OPEN + 330));
    expect(c[0].t).toBe(OPEN - 86400 * 3); // the session before
  });

  it("option chart: one candle per 5 minutes so far, with Greeks", () => {
    const ch = d.optionChart("S260106P26000", OPEN + 650)!;
    expect(ch.candles.map((x) => x.t)).toEqual([OPEN, OPEN + 300, OPEN + 600]);
    expect(Number(ch.candles.at(-1)!.c)).toBe(
      d.optionPrice("S260106P26000", OPEN + 650),
    );
    expect(ch.greeks[0].delta).toBeLessThan(0);
  });
});

describe("clock", () => {
  it("steps by speed and stops at the close", () => {
    expect(step(100, 250, 20, 1000)).toBe(105);
    expect(step(990, 1000, 60, 1000)).toBe(1000);
  });
  it("reads HH:MM on the replayed day", () => {
    expect(timeOnDay({ open_ts: OPEN }, "10:30")).toBe(OPEN + 75 * 60);
    expect(timeOnDay({ open_ts: OPEN }, "x")).toBeNull();
  });
  it("groups minutes into 5-minute candles from 09:15", () => {
    const g = group(
      [
        [OPEN, 1, 3, 0, 2, 1],
        [OPEN + 60, 2, 5, 1, 4, 2],
        [OPEN + 300, 4, 4, 4, 4, 0],
      ],
      300,
    );
    expect(g).toEqual([
      [OPEN, 1, 5, 0, 4, 3],
      [OPEN + 300, 4, 4, 4, 4, 0],
    ]);
  });
});
