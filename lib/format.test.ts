import { describe, expect, it } from "vitest";

import { money, rupees, shortRupees, signed } from "@/lib/format";

describe("format", () => {
  it("always shows two decimals in Indian grouping", () => {
    expect(money("1351.0")).toBe("1,351.00");
    expect(money("103423.61")).toBe("1,03,423.61");
  });

  it("puts the sign before the rupee symbol", () => {
    expect(rupees("-4024.75", true)).toBe("-₹4,024.75");
    expect(rupees("866.52", true)).toBe("+₹866.52");
    expect(rupees("1351")).toBe("₹1,351.00");
    expect(rupees("-5")).toBe("-₹5.00");
  });

  it("signs plain numbers", () => {
    expect(signed("-26.5")).toBe("-26.50");
    expect(signed(0)).toBe("+0.00");
  });

  it("shortens rupees for chart axes", () => {
    expect(shortRupees(1158400)).toBe("₹11.58L");
    expect(shortRupees(23400000)).toBe("₹2.34Cr");
    expect(shortRupees(-45000)).toBe("-₹45,000");
  });
});
