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
