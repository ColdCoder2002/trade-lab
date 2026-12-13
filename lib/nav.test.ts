import { describe, expect, it } from "vitest";

import { MORE_ITEMS, NAV_ITEMS, isActive } from "@/lib/nav";

describe("isActive", () => {
  it("matches home only on /", () => {
    expect(isActive("/", "/")).toBe(true);
    expect(isActive("/sectors", "/")).toBe(false);
  });

  it("matches a section and its sub pages", () => {
    expect(isActive("/chart", "/chart")).toBe(true);
    expect(isActive("/chart/TCS", "/chart")).toBe(true);
    expect(isActive("/charts", "/chart")).toBe(false);
  });
});

describe("NAV_ITEMS", () => {
  it("has unique hrefs", () => {
    const hrefs = NAV_ITEMS.map((i) => i.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });
});

describe("MORE_ITEMS", () => {
  it("has unique hrefs and every main page on tablets", () => {
    const hrefs = MORE_ITEMS.map((i) => i.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
    for (const item of NAV_ITEMS) expect(hrefs).toContain(item.href);
  });
});
