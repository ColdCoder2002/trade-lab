/** Month-by-month returns of a backtest's equity line (calendar months in IST). */

export type YearRow = { year: number; months: (number | null)[]; total: number | null };

const IST_MS = 5.5 * 3600 * 1000;

/** % change of the last equity of each month over the last equity of the month before
 * (the starting capital for the first month); year totals compound the same way. */
export function monthlyReturns(points: { t: number; equity: string }[], capital: number): YearRow[] {
  const lastOf = new Map<string, number>(); // "2026-03" -> equity
  for (const p of points) {
    const d = new Date(p.t * 1000 + IST_MS);
    lastOf.set(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`, Number(p.equity));
  }
  const keys = [...lastOf.keys()].sort();
  if (!keys.length) return [];
  const rows = new Map<number, YearRow>();
  let prev = capital;
  let yearStart = capital;
  let year = Number(keys[0].slice(0, 4));
  for (const k of keys) {
    const y = Number(k.slice(0, 4));
    const m = Number(k.slice(5, 7)) - 1;
    if (y !== year) {
      yearStart = prev;
      year = y;
    }
    const row = rows.get(y) ?? { year: y, months: Array<number | null>(12).fill(null), total: null };
    const v = lastOf.get(k)!;
    row.months[m] = prev ? ((v / prev - 1) * 100) : null;
    row.total = yearStart ? ((v / yearStart - 1) * 100) : null;
    rows.set(y, row);
    prev = v;
  }
  return [...rows.values()].sort((a, b) => b.year - a.year);
}
