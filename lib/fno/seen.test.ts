import { describe, expect, it } from "vitest";

import { addSeen, liveSeen, parseSeen, type Seen } from "./seen";

const s = (token: string, expiry = "2026-12-15"): Seen => ({ token, strike: "25900", side: "ce", expiry });

describe("seen strikes", () => {
  it("keeps the newest first, once each, up to the limit", () => {
    let list: Seen[] = [];
    for (const t of ["a", "b", "c", "a"]) list = addSeen(list, s(t), 3);
    expect(list.map((x) => x.token)).toEqual(["a", "c", "b"]);
    expect(addSeen(list, s("d"), 3).map((x) => x.token)).toEqual(["d", "a", "c"]);
  });

  it("drops expired contracts and bad stored data", () => {
    expect(liveSeen([s("a", "2026-12-08"), s("b")], "2026-12-10").map((x) => x.token)).toEqual(["b"]);
    expect(parseSeen("not json")).toEqual([]);
    expect(parseSeen(JSON.stringify([s("a"), { token: 1 }]))).toEqual([s("a")]);
  });
});
