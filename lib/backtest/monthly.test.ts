import { describe, expect, it } from "vitest";

import { monthlyReturns } from "@/lib/backtest/monthly";

const t = (iso: string) => Math.floor(new Date(`${iso}T10:00:00+05:30`).getTime() / 1000);

describe("monthly returns", () => {
  it("chains months from the capital and compounds year totals", () => {
    const rows = monthlyReturns(
      [
        { t: t("2025-11-10"), equity: "105000" },
        { t: t("2025-11-28"), equity: "110000" }, // November ends at 1,10,000: +10%
        { t: t("2025-12-31"), equity: "99000" }, // -10%
        { t: t("2026-01-15"), equity: "108900" }, // +10%; 2026 so far +10% over 99,000
      ],
      100000,
    );
    expect(rows.map((r) => r.year)).toEqual([2026, 2025]);
    const [y26, y25] = rows;
    expect(y25.months[10]).toBeCloseTo(10);
    expect(y25.months[11]).toBeCloseTo(-10);
    expect(y25.total).toBeCloseTo(-1); // 1,00,000 -> 99,000
    expect(y26.months[0]).toBeCloseTo(10);
    expect(y26.months[1]).toBeNull();
    expect(y26.total).toBeCloseTo(10);
    expect(monthlyReturns([], 100000)).toEqual([]);
  });
});
