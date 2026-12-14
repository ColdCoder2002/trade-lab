import { chartTime, type Ohlcv } from "@/components/chart/chart-theme";
import type { Interval } from "@/lib/api";
import { isMarketOpen } from "@/lib/market";

const IST = 19800;
const OPEN = 9 * 3600 + 15 * 60; // 09:15 IST, where intraday candles start
const SECONDS: Partial<Record<Interval, number>> = { "5m": 300, "15m": 900, "1h": 3600, "2h": 7200, "4h": 14400 };

/** Start (epoch seconds) of the intraday candle that holds `now`; candles count from 09:15 IST. */
export function bucketStart(now: number, interval: Interval): number | null {
  const len = SECONDS[interval];
  if (!len) return null;
  const day = Math.floor((now + IST) / 86400) * 86400 - IST; // IST midnight
  const open = day + OPEN;
  if (now < open) return null;
  return open + Math.floor((now - open) / len) * len;
}

const istDate = (t: number) => new Date((t + IST) * 1000).toISOString().slice(0, 10);

/** Which day / week (its Monday) / month an epoch second falls in, in IST. */
export function periodOf(t: number, interval: Interval): string {
  const day = istDate(t);
  if (interval === "1mo") return day.slice(0, 7);
  if (interval !== "1w") return day;
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/** The last candle moved by a live price: updated in place, or a new candle once its time came.
 * Daily and longer candles move their close / high / low; while the market is open, a tick in a
 * new day / week / month (stored candles end yesterday) starts that candle. Null when nothing
 * changes. */
export function foldTick(last: Ohlcv | undefined, price: number, now: number, interval: Interval): Ohlcv | null {
  if (!last || !(price > 0)) return null;
  const start = bucketStart(now, interval);
  if (start !== null && start > last.raw) {
    return { time: chartTime(start), raw: start, open: price, high: price, low: price, close: price, volume: 0 };
  }
  if (start === null && SECONDS[interval]) return null; // before the open
  if (!SECONDS[interval] && periodOf(now, interval) > periodOf(last.raw, interval)) {
    if (!isMarketOpen(new Date(now * 1000))) return null; // a holiday or after hours: nothing traded yet
    // same time of day as the stored candles, on today's date
    const raw = last.raw + Math.round((Date.parse(istDate(now)) - Date.parse(istDate(last.raw))) / 1000);
    return { time: chartTime(raw), raw, open: price, high: price, low: price, close: price, volume: 0 };
  }
  return { ...last, close: price, high: Math.max(last.high, price), low: Math.min(last.low, price) };
}
