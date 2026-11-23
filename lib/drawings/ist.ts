/** IST helpers for the drawing Coordinates tab (<input type="datetime-local">). */

const IST = 19800;

export function toIstInput(t: number): string {
  return new Date((t + IST) * 1000).toISOString().slice(0, 16);
}

export function fromIstInput(s: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(s);
  if (!m) return null;
  const [, y, mo, d, h, mi] = m.map(Number);
  return Date.UTC(y, mo - 1, d, h, mi) / 1000 - IST;
}
