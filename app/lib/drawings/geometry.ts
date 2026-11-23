/** Screen-space geometry for drawing tools (CSS pixels). */

export type Px = { x: number; y: number };

export const dist = (a: Px, b: Px) => Math.hypot(a.x - b.x, a.y - b.y);

/** Distance from p to the segment a-b (or the ray / line when extended). */
export function distToLine(p: Px, a: Px, b: Px, extendA = false, extendB = false): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return dist(p, a);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  if (!extendA) t = Math.max(t, 0);
  if (!extendB) t = Math.min(t, 1);
  return dist(p, { x: a.x + t * dx, y: a.y + t * dy });
}

/** Push a and/or b far out along the line so canvas clipping draws it edge to edge. */
export function extend(a: Px, b: Px, extendA: boolean, extendB: boolean, size: number): [Px, Px] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) return [a, b];
  const k = (size * 4) / len;
  return [extendA ? { x: a.x - dx * k, y: a.y - dy * k } : a, extendB ? { x: b.x + dx * k, y: b.y + dy * k } : b];
}

/** Screen angle of a→b in degrees, counter-clockwise positive (up is positive). */
export const angleDeg = (a: Px, b: Px) => (Math.atan2(a.y - b.y, b.x - a.x) * 180) / Math.PI;

/** Stats shown by the Info Line / Price Range tools. */
export function moveStats(p1: number, p2: number, t1: number, t2: number, bars: number) {
  const change = p2 - p1;
  const pct = p1 !== 0 ? (change / Math.abs(p1)) * 100 : 0;
  return { change, pct, bars: Math.round(bars), seconds: t2 - t1 };
}

/** "3d 4h", "45m", "2w 1d" style span. */
export function span(seconds: number): string {
  const s = Math.abs(seconds);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d >= 7) return `${Math.floor(d / 7)}w${d % 7 ? ` ${d % 7}d` : ""}`;
  if (d) return `${d}d${h ? ` ${h}h` : ""}`;
  if (h) return `${h}h${m ? ` ${m}m` : ""}`;
  return `${m}m`;
}
