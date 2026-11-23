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

/** NSE cash market: Mon-Fri 09:15-15:30 IST (holiday calendar comes in Phase 1). */
export function isMarketOpen(now: Date = new Date()): boolean {
  const d = istNow(now);
  const mins = d.getHours() * 60 + d.getMinutes();
  const day = d.getDay();
  return day >= 1 && day <= 5 && mins >= 9 * 60 + 15 && mins <= 15 * 60 + 30;
}

const OPEN_MIN = 9 * 60 + 15;
const CLOSE_MIN = 15 * 60 + 30;
const DAY_MIN = 24 * 60;

export type MarketClock = { open: boolean; minutesLeft: number };

/** Open/closed plus whole minutes until it closes (if open) or next opens (weekdays only). */
export function marketClock(now: Date = new Date()): MarketClock {
  const ist = new Date(now.getTime() + IST_OFFSET_MIN * 60_000);
  const mins = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const day = ist.getUTCDay();
  const weekday = day >= 1 && day <= 5;
  if (weekday && mins >= OPEN_MIN && mins <= CLOSE_MIN) {
    return { open: true, minutesLeft: CLOSE_MIN - mins };
  }
  for (let ahead = 0; ahead <= 7; ahead++) {
    const d = (day + ahead) % 7;
    const until = ahead * DAY_MIN + OPEN_MIN - mins;
    if (d >= 1 && d <= 5 && until > 0) return { open: false, minutesLeft: until };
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

export function greeting(now: Date = new Date()): string {
  const h = new Date(now.getTime() + IST_OFFSET_MIN * 60_000).getUTCHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}
