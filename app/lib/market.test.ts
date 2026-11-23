import { describe, expect, it } from "vitest";

import { isMarketOpen, istToday } from "./market";

// Times are given in UTC; IST = UTC + 5:30.
const utc = (s: string) => new Date(`${s}Z`);

describe("isMarketOpen", () => {
  it("is open during the session on a weekday", () => {
    expect(isMarketOpen(utc("2026-11-23T03:45:00"))).toBe(true); // Mon 09:15 IST
    expect(isMarketOpen(utc("2026-11-23T10:00:00"))).toBe(true); // Mon 15:30 IST
  });

  it("is closed outside the session", () => {
    expect(isMarketOpen(utc("2026-11-23T03:44:00"))).toBe(false); // 09:14 IST
    expect(isMarketOpen(utc("2026-11-23T10:01:00"))).toBe(false); // 15:31 IST
  });

  it("is closed on weekends", () => {
    expect(isMarketOpen(utc("2026-11-21T05:00:00"))).toBe(false); // Sat 10:30 IST
    expect(isMarketOpen(utc("2026-11-22T05:00:00"))).toBe(false); // Sun
  });
});

describe("istToday", () => {
  it("rolls over at IST midnight, not UTC midnight", () => {
    expect(istToday(utc("2026-11-23T18:29:00"))).toBe("2026-11-23"); // 23:59 IST
    expect(istToday(utc("2026-11-23T18:30:00"))).toBe("2026-11-24"); // 00:00 IST
  });
});
