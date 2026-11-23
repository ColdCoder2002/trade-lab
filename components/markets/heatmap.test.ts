import { describe, expect, it } from "vitest";

import { heatColor, heatText } from "@/components/markets/heatmap";

function rgb(c: string): number[] {
  return (c.match(/\d+/g) ?? []).map(Number);
}
const brightness = (c: string) => rgb(c).reduce((a, b) => a + b, 0);

describe("heatColor", () => {
  it("gets darker as the fall gets bigger", () => {
    expect(brightness(heatColor(-0.5))).toBeGreaterThan(brightness(heatColor(-1.5)));
    expect(brightness(heatColor(-1.5))).toBeGreaterThan(brightness(heatColor(-3)));
    expect(heatColor(-3)).toBe(heatColor(-8)); // capped at 3%
  });

  it("gets darker as the rise gets bigger and uses green", () => {
    expect(brightness(heatColor(0.5))).toBeGreaterThan(brightness(heatColor(2.5)));
    const [r, g] = rgb(heatColor(1));
    expect(g).toBeGreaterThan(r);
  });

  it("shows flat moves in grey", () => {
    expect(heatColor(0)).toBe(heatColor(0.01));
    expect(heatColor(0)).not.toContain("rgb");
  });

  it("picks readable text", () => {
    expect(heatText(-0.3)).toBe("#0b0b0d"); // light red tile
    expect(heatText(-3)).toBe("#fff"); // dark red tile
  });
});
