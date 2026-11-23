import { describe, expect, it } from "vitest";

import { formatDuration, greeting, isMarketOpen, istToday, marketClock } from "@/lib/market";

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

describe("marketClock", () => {
  it("counts down to the close while open", () => {
    expect(marketClock(utc("2026-11-23T03:45:00"))).toEqual({ open: true, minutesLeft: 375 });
    expect(marketClock(utc("2026-11-23T10:00:00"))).toEqual({ open: true, minutesLeft: 0 });
  });

  it("counts to the same day's open before 09:15", () => {
    expect(marketClock(utc("2026-11-23T02:45:00"))).toEqual({ open: false, minutesLeft: 60 });
  });

  it("counts to the next weekday after the close", () => {
    // Mon 15:31 IST -> Tue 09:15 IST
    expect(marketClock(utc("2026-11-30T10:01:00"))).toEqual({ open: false, minutesLeft: 1064 });
  });

  it("skips the weekend", () => {
    // Fri 16:00 IST -> Mon 09:15 IST
    expect(marketClock(utc("2026-11-27T10:30:00")).minutesLeft).toBe(2 * 1440 + 17 * 60 + 15);
  });
});

describe("formatDuration", () => {
  it("picks the two largest units", () => {
    expect(formatDuration(5)).toBe("5m");
    expect(formatDuration(135)).toBe("2h 15m");
    expect(formatDuration(3000)).toBe("2d 2h");
  });
});

describe("greeting", () => {
  it("uses IST hours", () => {
    expect(greeting(utc("2026-11-23T02:00:00"))).toBe("Good morning"); // 07:30 IST
    expect(greeting(utc("2026-11-23T08:00:00"))).toBe("Good afternoon"); // 13:30 IST
    expect(greeting(utc("2026-11-23T13:00:00"))).toBe("Good evening"); // 18:30 IST
  });
});

describe("holidays", () => {
  it("is closed on an NSE holiday", () => {
    // Tue 2026-11-24 (Guru Nanak Jayanti) 10:30 IST
    expect(isMarketOpen(utc("2026-11-24T05:00:00"))).toBe(false);
  });

  it("skips the holiday when counting to the next open", () => {
    // Mon 2026-11-23 16:00 IST -> Wed 2026-11-25 09:15 IST
    expect(marketClock(utc("2026-11-23T10:30:00")).minutesLeft).toBe(1440 + 17 * 60 + 15);
  });
});
