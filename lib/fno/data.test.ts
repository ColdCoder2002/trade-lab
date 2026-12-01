import { describe, expect, it } from "vitest";

import { day, intervalLabel, size, strikeStep } from "./data";

describe("fno data helpers", () => {
  it("formats IST days without a time zone shift", () => {
    expect(day("2026-12-08")).toBe("8 Dec 2026");
    expect(day(null)).toBe("—");
  });
  it("formats sizes", () => {
    expect(size(512.4)).toBe("512 KB");
    expect(size(2048)).toBe("2.0 MB");
  });
  it("labels intervals and strike steps", () => {
    expect(intervalLabel("5m")).toBe("5 minute");
    expect(intervalLabel("15m")).toBe("15m");
    expect(strikeStep("50.00")).toBe("50");
    expect(strikeStep(null)).toBe("—");
  });
});
