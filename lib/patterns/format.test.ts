import { describe, expect, it } from "vitest";

import { moveTone, notTakenReason } from "@/lib/patterns/format";

describe("pattern formatters", () => {
  it("colours the move by the pattern's direction", () => {
    expect(moveTone("bull", 2.3)).toBe("text-emerald-400");
    expect(moveTone("bull", -1)).toBe("text-rose-400");
    expect(moveTone("bear", 2.34)).toBe("text-rose-400"); // went up after a bearish pattern
    expect(moveTone("bear", -3)).toBe("text-emerald-400");
    expect(moveTone("neutral", 4)).toBe("text-zinc-300");
    expect(moveTone("bull", null)).toBe("text-zinc-300");
  });

  it("explains why a trade was not taken", () => {
    expect(notTakenReason({ skipped: "too_close", target_gap: 0.22 }, 5)).toBe("target too close (0.22% away, min 5%)");
    expect(notTakenReason({ skipped: "neutral" })).toBe("neutral");
    expect(notTakenReason({ skipped: null })).toBe("too recent");
  });
});
