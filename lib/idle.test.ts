import { describe, expect, it } from "vitest";

import { createIdleStore } from "./idle";

describe("idle store", () => {
  it("goes idle after the timeout and wakes on activity", () => {
    const s = createIdleStore(1000, 0);
    let calls = 0;
    s.subscribe(() => calls++);

    expect(s.check(999)).toBe(false);
    expect(s.idle()).toBe(false);

    expect(s.check(1000)).toBe(true);
    expect(s.idle()).toBe(true);
    expect(s.check(5000)).toBe(false); // no repeat notice

    s.touch(6000);
    expect(s.idle()).toBe(false);
    expect(calls).toBe(2);
  });

  it("activity pushes the deadline back", () => {
    const s = createIdleStore(1000, 0);
    s.touch(800);
    expect(s.check(1500)).toBe(false);
    expect(s.check(1800)).toBe(true);
  });

  it("touch while awake does not notify", () => {
    const s = createIdleStore(1000, 0);
    let calls = 0;
    s.subscribe(() => calls++);
    s.touch(10);
    s.touch(20);
    expect(calls).toBe(0);
  });
});
