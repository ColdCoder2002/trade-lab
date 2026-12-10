import { describe, expect, it } from "vitest";

import { SIDE_DEFAULT, SIDE_MAX, SIDE_MIN, clampSide, parseSide } from "./side-width";

describe("side width", () => {
  it("keeps the chain column between its limits", () => {
    expect(clampSide(100)).toBe(SIDE_MIN);
    expect(clampSide(5000)).toBe(SIDE_MAX);
    expect(clampSide(451.6)).toBe(452);
  });

  it("falls back to the default for missing or bad values", () => {
    expect(parseSide(null)).toBe(SIDE_DEFAULT);
    expect(parseSide("abc")).toBe(SIDE_DEFAULT);
    expect(parseSide("600")).toBe(600);
  });
});
