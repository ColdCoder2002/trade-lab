import { expect, it } from "vitest";

import { pairFloor } from "./pair";

const RULE = { stop_pct: 30, arm_pct: 50, give_pct: 30 };

it("trails only after half is made (the same numbers as the server's test)", () => {
  const floors = [100, 149, 150, 200, 300].map((peak) => pairFloor(100, peak, RULE));
  expect(floors).toEqual([70, 70, 135, 170, 240]);
});
