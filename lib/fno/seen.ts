/** Strikes the user opened on the F&O page: shown with live prices in the top strip. */

import type { Side } from "./live";

export type Seen = { token: string; strike: string; side: Side; expiry: string };

export const SEEN_KEY = "tl.fno.seen.v1";
export const SEEN_MAX = 8;

/** Newest first, each contract once, at most `max`. */
export function addSeen(list: Seen[], item: Seen, max = SEEN_MAX): Seen[] {
  return [item, ...list.filter((s) => s.token !== item.token)].slice(0, max);
}

/** Drops contracts whose expiry has passed (dates as YYYY-MM-DD, IST). */
export function liveSeen(list: Seen[], todayIst: string): Seen[] {
  return list.filter((s) => s.expiry >= todayIst);
}

export function parseSeen(raw: string | null): Seen[] {
  try {
    const v: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(v)) return [];
    return v.filter(
      (s): s is Seen =>
        !!s && typeof s.token === "string" && typeof s.strike === "string" && (s.side === "ce" || s.side === "pe") && typeof s.expiry === "string",
    );
  } catch {
    return [];
  }
}
