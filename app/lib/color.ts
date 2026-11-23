/** Colour helpers for indicator styles (hex / rgba with opacity). */

export type Rgba = { r: number; g: number; b: number; a: number };

export function parseColor(c: string): Rgba {
  const s = c.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3,8})$/.exec(s);
  if (hex) {
    let h = hex[1];
    if (h.length === 3 || h.length === 4) h = [...h].map((x) => x + x).join("");
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1;
    return { r, g, b, a: Math.round(a * 100) / 100 };
  }
  const m = /^rgba?\(([^)]+)\)$/.exec(s);
  if (m) {
    const [r, g, b, a = "1"] = m[1].split(",").map((x) => x.trim());
    return { r: Number(r), g: Number(g), b: Number(b), a: Number(a) };
  }
  return { r: 41, g: 98, b: 255, a: 1 };
}

const hex2 = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");

export const toHex = ({ r, g, b }: Rgba) => `#${hex2(r)}${hex2(g)}${hex2(b)}`;

export function toCss(c: Rgba): string {
  return c.a >= 1 ? toHex(c) : `rgba(${c.r},${c.g},${c.b},${Math.round(c.a * 100) / 100})`;
}

/** Same colour with a new opacity (0..1). */
export const withAlpha = (c: string, a: number) => toCss({ ...parseColor(c), a: Math.max(0, Math.min(1, a)) });
