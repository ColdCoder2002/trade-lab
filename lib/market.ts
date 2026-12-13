import holidayData from "@/lib/nse-holidays.json";

const IST_OFFSET_MIN = 330;

/** Wall-clock IST time as a Date whose local fields read in IST. */
export function istNow(now: Date = new Date()): Date {
  return new Date(now.getTime() + (now.getTimezoneOffset() + IST_OFFSET_MIN) * 60_000);
}

export function istToday(now: Date = new Date()): string {
  const d = istNow(now);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

const HOLIDAYS = new Set<string>(holidayData.dates);

function ymd(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

/** Trading day check on an IST-shifted date (UTC fields read as IST). */
function isTradingIst(ist: Date): boolean {
  const day = ist.getUTCDay();
  return day >= 1 && day <= 5 && !HOLIDAYS.has(ymd(ist));
}

export function isHoliday(dateIst: string): boolean {
  return HOLIDAYS.has(dateIst);
}

/** NSE cash market: 09:15-15:30 IST on trading days (weekends and NSE holidays closed). */
export function isMarketOpen(now: Date = new Date()): boolean {
  return marketClock(now).open;
}

const OPEN_MIN = 9 * 60 + 15;
const CLOSE_MIN = 15 * 60 + 30;
const DAY_MIN = 24 * 60;

export type MarketClock = { open: boolean; minutesLeft: number };

/** Open/closed plus whole minutes until it closes (if open) or next opens (skips holidays). */
export function marketClock(now: Date = new Date()): MarketClock {
  const ist = new Date(now.getTime() + IST_OFFSET_MIN * 60_000);
  const mins = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  if (isTradingIst(ist) && mins >= OPEN_MIN && mins <= CLOSE_MIN) {
    return { open: true, minutesLeft: CLOSE_MIN - mins };
  }
  for (let ahead = 0; ahead <= 14; ahead++) {
    const day = new Date(ist.getTime() + ahead * DAY_MIN * 60_000);
    const until = ahead * DAY_MIN + OPEN_MIN - mins;
    if (isTradingIst(day) && until > 0) return { open: false, minutesLeft: until };
  }
  return { open: false, minutesLeft: 0 };
}

export function formatDuration(minutes: number): string {
  const d = Math.floor(minutes / DAY_MIN);
  const h = Math.floor((minutes % DAY_MIN) / 60);
  const m = minutes % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

/** Sector indices shown on the Markets home and in the Daily. */
export const SECTORS = new Set([
  "BANKNIFTY",
  "NIFTYIT",
  "FINNIFTY",
  "NIFTYPVTBANK",
  "NIFTYPSUBANK",
  "NIFTYAUTO",
  "NIFTYPHARMA",
  "NIFTYFMCG",
  "NIFTYMETAL",
  "NIFTYENERGY",
  "NIFTYREALTY",
  "NIFTYINFRA",
  "NIFTYMEDIA",
  "NIFTYCONSUMPTION",
]);
