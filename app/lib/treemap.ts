/** Squarified treemap (Bruls et al.): tiles with areas proportional to weight, close to square. */

export type Rect = { x: number; y: number; w: number; h: number };
export type Tile<T> = Rect & { item: T };

type Node<T> = { item: T; area: number };

function worst<T>(row: Node<T>[], side: number): number {
  if (row.length === 0) return Infinity;
  let sum = 0;
  let max = 0;
  let min = Infinity;
  for (const n of row) {
    sum += n.area;
    max = Math.max(max, n.area);
    min = Math.min(min, n.area);
  }
  const s2 = sum * sum;
  const side2 = side * side;
  return Math.max((side2 * max) / s2, s2 / (side2 * min));
}

function layoutRow<T>(row: Node<T>[], r: Rect, out: Tile<T>[]): Rect {
  const sum = row.reduce((a, n) => a + n.area, 0);
  if (r.w >= r.h) {
    const width = sum / r.h;
    let y = r.y;
    for (const n of row) {
      const h = n.area / width;
      out.push({ item: n.item, x: r.x, y, w: width, h });
      y += h;
    }
    return { x: r.x + width, y: r.y, w: r.w - width, h: r.h };
  }
  const height = sum / r.w;
  let x = r.x;
  for (const n of row) {
    const w = n.area / height;
    out.push({ item: n.item, x, y: r.y, w, h: height });
    x += w;
  }
  return { x: r.x, y: r.y + height, w: r.w, h: r.h - height };
}

export function treemap<T>(items: { item: T; weight: number }[], rect: Rect): Tile<T>[] {
  const positive = items.filter((i) => i.weight > 0 && Number.isFinite(i.weight));
  const total = positive.reduce((a, i) => a + i.weight, 0);
  if (total <= 0 || rect.w <= 0 || rect.h <= 0) return [];
  const scale = (rect.w * rect.h) / total;
  const nodes = positive
    .map((i) => ({ item: i.item, area: i.weight * scale }))
    .sort((a, b) => b.area - a.area);

  const out: Tile<T>[] = [];
  let r = { ...rect };
  let row: Node<T>[] = [];
  let i = 0;
  while (i < nodes.length) {
    const side = Math.min(r.w, r.h);
    const next = [...row, nodes[i]];
    if (row.length === 0 || worst(next, side) <= worst(row, side)) {
      row = next;
      i++;
    } else {
      r = layoutRow(row, r, out);
      row = [];
    }
  }
  if (row.length) layoutRow(row, r, out);
  return out;
}

/** Two-level treemap: groups (e.g. sectors) first, then items inside each group. */
export function groupedTreemap<T>(
  items: { item: T; weight: number; group: string }[],
  rect: Rect,
  header = 0,
): { group: string; rect: Rect; tiles: Tile<T>[] }[] {
  const groups = new Map<string, { item: T; weight: number }[]>();
  for (const i of items) groups.set(i.group, [...(groups.get(i.group) ?? []), i]);
  const outer = treemap(
    [...groups.entries()].map(([group, list]) => ({
      item: { group, list },
      weight: list.reduce((a, x) => a + x.weight, 0),
    })),
    rect,
  );
  return outer.map((g) => {
    const h = g.h > header * 3 ? header : 0;
    const inner = { x: g.x, y: g.y + h, w: g.w, h: g.h - h };
    return { group: g.item.group, rect: g, tiles: treemap(g.item.list, inner) };
  });
}
