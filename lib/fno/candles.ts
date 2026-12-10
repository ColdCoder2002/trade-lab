import type { Bar } from "@/lib/fno/live";

const IST = 19800;
const OPEN = 9 * 3600 + 15 * 60; // 09:15 IST, seconds into the day

/** Start (UTC seconds) of the candle a time falls in, with candles counted from 09:15 IST. */
export function bucket(t: number, minutes: number): number {
  const step = minutes * 60;
  const local = t + IST;
  const day = Math.floor(local / 86400) * 86400;
  const since = local - day - OPEN;
  return day + OPEN + Math.floor(since / step) * step - IST;
}

/** 5m bars joined into longer candles (15m, 30m, 1h). */
export function joinBars(bars: Bar[], minutes: number): Bar[] {
  if (minutes <= 5) return bars;
  const out: Bar[] = [];
  for (const b of bars) {
    const t = bucket(b.t, minutes);
    const last = out[out.length - 1];
    if (last && last.t === t) {
      last.h = Math.max(last.h, b.h);
      last.l = Math.min(last.l, b.l);
      last.c = b.c;
      last.v += b.v;
    } else {
      out.push({ ...b, t });
    }
  }
  return out;
}

/** A line (OI, IV...) on the same longer candles: the last value of each one. */
export function joinPoints(points: { t: number; v: number }[], minutes: number): { t: number; v: number }[] {
  if (minutes <= 5) return points;
  const out: { t: number; v: number }[] = [];
  for (const p of points) {
    const t = bucket(p.t, minutes);
    const last = out[out.length - 1];
    if (last && last.t === t) last.v = p.v;
    else out.push({ t, v: p.v });
  }
  return out;
}
