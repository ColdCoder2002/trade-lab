import { describe, expect, it } from "vitest";

import { groupedTreemap, treemap } from "@/lib/treemap";

const rect = { x: 0, y: 0, w: 600, h: 400 };

describe("treemap", () => {
  it("gives each tile an area proportional to its weight", () => {
    const weights = [10.38, 9.05, 7.58, 5.1, 4.2, 3.79, 1, 1, 1, 0.5];
    const tiles = treemap(weights.map((w, i) => ({ item: i, weight: w })), rect);
    const total = weights.reduce((a, b) => a + b, 0);
    expect(tiles).toHaveLength(weights.length);
    for (const t of tiles) {
      expect((t.w * t.h) / (rect.w * rect.h)).toBeCloseTo(weights[t.item] / total, 6);
    }
  });

  it("stays inside the box without overlaps", () => {
    const tiles = treemap(Array.from({ length: 50 }, (_, i) => ({ item: i, weight: 50 - i })), rect);
    const eps = 1e-6;
    for (const t of tiles) {
      expect(t.x).toBeGreaterThanOrEqual(-eps);
      expect(t.y).toBeGreaterThanOrEqual(-eps);
      expect(t.x + t.w).toBeLessThanOrEqual(rect.w + eps);
      expect(t.y + t.h).toBeLessThanOrEqual(rect.h + eps);
    }
    for (let i = 0; i < tiles.length; i++)
      for (let j = i + 1; j < tiles.length; j++) {
        const a = tiles[i];
        const b = tiles[j];
        const overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        expect(overlapX <= eps || overlapY <= eps).toBe(true);
      }
  });

  it("ignores zero and invalid weights", () => {
    expect(treemap([{ item: 1, weight: 0 }, { item: 2, weight: Number.NaN }], rect)).toEqual([]);
  });
});

describe("groupedTreemap", () => {
  it("keeps every item and sizes groups by total weight", () => {
    const items = [
      { item: "HDFCBANK", weight: 10, group: "Fin" },
      { item: "ICICIBANK", weight: 9, group: "Fin" },
      { item: "TCS", weight: 3, group: "IT" },
    ];
    const groups = groupedTreemap(items, rect, 16);
    expect(groups.flatMap((g) => g.tiles.map((t) => t.item)).sort()).toEqual(["HDFCBANK", "ICICIBANK", "TCS"]);
    const fin = groups.find((g) => g.group === "Fin");
    expect(fin && (fin.rect.w * fin.rect.h) / (rect.w * rect.h)).toBeCloseTo(19 / 22, 6);
  });
});
