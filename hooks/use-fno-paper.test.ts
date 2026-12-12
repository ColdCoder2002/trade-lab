import { describe, expect, it } from "vitest";

import { simStage } from "./use-fno-paper";

describe("simulator sync stages", () => {
  it("changes at the 15:15 square-off and at the close", () => {
    expect(simStage(100, 200, 300)).toBe(0);
    expect(simStage(200, 200, 300)).toBe(1);
    expect(simStage(299, 200, 300)).toBe(1);
    expect(simStage(300, 200, 300)).toBe(2);
  });
});
