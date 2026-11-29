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
    expect(notTakenReason({ skipped: "too_close", target_gap: 1.16 }, 1.5)).toBe("target too close (1.2R, min 1.5R)");
    expect(notTakenReason({ skipped: "bearish" })).toBe("bearish, info only");
    expect(notTakenReason({ skipped: "gap" })).toBe("gapped too far");
    expect(notTakenReason({ skipped: "neutral" })).toBe("neutral");
    expect(notTakenReason({ skipped: null })).toBe("too recent");
  });
});
