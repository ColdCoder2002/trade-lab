import { describe, expect, it } from "vitest";

import { CHARGE_KEYS, holdLabel, holding } from "@/lib/backtest/report";
import type { BacktestTrade } from "@/lib/backtest/types";

const t = (days: number, open = false) => ({ days_held: days, is_open: open }) as BacktestTrade;

describe("holding periods", () => {
  it("labels days, months and years", () => {
    expect(holdLabel(0)).toBe("same day");
    expect(holdLabel(1)).toBe("1 day");
    expect(holdLabel(12)).toBe("12 days");
    expect(holdLabel(61)).toBe("2 mo");
    expect(holdLabel(45)).toBe("1 mo 15 d");
    expect(holdLabel(365)).toBe("1 yr");
    expect(holdLabel(800)).toBe("2 yr 2 mo");
  });

  it("summarises closed trades only", () => {
    expect(holding([t(10), t(30), t(5), t(999, true)])).toEqual({ avg: 15, shortest: 5, longest: 30, total: 45 });
    expect(holding([t(3, true)])).toBeNull();
  });

  it("explains every charge", () => {
    expect(CHARGE_KEYS).toEqual(["brokerage", "stt", "exchange", "sebi", "stamp", "gst", "dp"]);
  });
});
