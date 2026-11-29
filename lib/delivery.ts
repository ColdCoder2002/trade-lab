/** NSE delivery figures on the pro chart (1D; summed per week / month for 1W / 1M): per-candle
 * values, ◆ spike marks, accumulation zones and heat-strip colours. Pure, so the chart and the
 * tests share it. */

export type DeliveryData = { days: string[]; qty: number[]; pct: number[] };
export type DeliveryView = "vol" | "spike" | "strip";
export type DayDelivery = { qty: number; pct: number; x: number | null }; // x: qty / 20-day avg
export type DeliveryPrefs = { on: boolean; views: DeliveryView[] };

export const VIEWS: { id: DeliveryView; label: string; about: string }[] = [
  { id: "vol", label: "Delivered volume", about: "Solid part of each volume bar = delivered, faded = intraday" },
  { id: "spike", label: "Spike marks", about: "◆ where delivery is over 2x its 20-day average, and accumulation zones" },
  { id: "strip", label: "Heat strip", about: "Strip under the candles: green / red = high delivery on an up / down day" },
];
export const AVG_DAYS = 20;
export const SPIKE_X = 2;
export const HIGH_X = 1.2; // "above its usual" for the strip and the zones
export const ZONE_DAYS = 5;
export const PREFS_KEY = "tl.chart.delivery";
const ALL: DeliveryView[] = VIEWS.map((v) => v.id);

/** Each day's figures with x = delivered shares over their average of the 20 days before. */
export function byDay(d: DeliveryData): Map<string, DayDelivery> {
  const out = new Map<string, DayDelivery>();
  let sum = 0;
  for (let i = 0; i < d.days.length; i++) {
    const n = Math.min(i, AVG_DAYS);
    const avg = n > 0 ? sum / n : 0;
    out.set(d.days[i], { qty: d.qty[i], pct: d.pct[i], x: n >= AVG_DAYS && avg > 0 ? d.qty[i] / avg : null });
    sum += d.qty[i];
    if (i >= AVG_DAYS) sum -= d.qty[i - AVG_DAYS];
  }
  return out;
}

/** Epoch seconds → the IST trading day, "YYYY-MM-DD". */
export function istDay(t: number): string {
  return new Date((t + 19800) * 1000).toISOString().slice(0, 10);
}

type Candle = { raw: number; open: number; close: number };

/** Weekly / monthly candles: each candle's days summed (delivered shares, and delivery % =
 * delivered / traded), keyed by the candle's first day so `byDay` and `align` work unchanged. */
export function perCandle(bars: Candle[], d: DeliveryData): DeliveryData {
  const out: DeliveryData = { days: [], qty: [], pct: [] };
  const starts = bars.map((b) => istDay(b.raw));
  let k = 0;
  for (let i = 0; i < starts.length; i++) {
    const end = starts[i + 1];
    let qty = 0;
    let traded = 0;
    while (k < d.days.length && d.days[k] < starts[i]) k++;
    for (; k < d.days.length && (end === undefined || d.days[k] < end); k++) {
      qty += d.qty[k];
      if (d.pct[k] > 0) traded += d.qty[k] / (d.pct[k] / 100);
    }
    if (traded > 0) {
      out.days.push(starts[i]);
      out.qty.push(qty);
      out.pct.push(Math.round((qty / traded) * 10000) / 100);
    }
  }
  return out;
}

export function align(bars: Candle[], days: Map<string, DayDelivery>): (DayDelivery | null)[] {
  return bars.map((b) => days.get(istDay(b.raw)) ?? null);
}

export function spikes(bars: Candle[], dl: (DayDelivery | null)[]): { i: number; x: number; down: boolean }[] {
  const out: { i: number; x: number; down: boolean }[] = [];
  dl.forEach((d, i) => {
    if (d?.x != null && d.x >= SPIKE_X) out.push({ i, x: d.x, down: bars[i].close < bars[i].open });
  });
  return out;
}

/** Accumulation: 5+ days running with delivery above its usual while the price held or rose
 * (last close at least the first open, less 1%). True for every candle inside such a run. */
export function zones(bars: Candle[], dl: (DayDelivery | null)[]): boolean[] {
  const out = bars.map(() => false);
  let start = 0;
  const close = (end: number) => {
    if (end - start >= ZONE_DAYS && bars[end - 1].close >= bars[start].open * 0.99) {
      for (let k = start; k < end; k++) out[k] = true;
    }
  };
  for (let i = 0; i <= bars.length; i++) {
    const x = i < bars.length ? dl[i]?.x : null;
    if (x == null || x < HIGH_X) {
      close(i);
      start = i + 1;
    }
  }
  return out;
}

/** Heat-strip cell: grey when usual, green / red (brighter with more delivery) when high. */
export function stripColor(d: DayDelivery | null, up: boolean): string | null {
  if (!d || d.x == null) return null;
  if (d.x < HIGH_X) return "rgba(113,113,122,0.35)";
  const a = Math.min(1, 0.4 + (d.x - HIGH_X) * 0.45).toFixed(2);
  return up ? `rgba(34,197,94,${a})` : `rgba(239,68,68,${a})`;
}

export function readPrefs(raw: string | null): DeliveryPrefs {
  try {
    const p = JSON.parse(raw ?? "") as Partial<DeliveryPrefs>;
    const views = Array.isArray(p.views) ? ALL.filter((v) => p.views?.includes(v)) : ALL;
    return { on: p.on === true, views };
  } catch {
    return { on: false, views: ALL };
  }
}
