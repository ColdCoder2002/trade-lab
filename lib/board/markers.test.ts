import { describe, expect, it } from "vitest";

import { signalMarks } from "@/lib/board/markers";
import type { BoardHit } from "@/lib/board/types";

const hit = (name: string, age: number): BoardHit => ({ strategy_id: name, name, family: "trend", age, proven: null });

describe("signal markers", () => {
  it("puts each signal on the candle where it started and groups same-day ones", () => {
    const days = ["2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20", "2026-11-23", "2026-11-24"];
    const marks = signalMarks(days, "2026-11-23", [hit("A", 0), hit("B", 2), hit("C", 0)]);
    expect(marks).toEqual([
      { index: 2, names: ["B"] },
      { index: 4, names: ["A", "C"] },
    ]);
    expect(signalMarks(days, "2026-11-01", [hit("A", 0)])).toEqual([]);
  });
});
