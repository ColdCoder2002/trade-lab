"use client";

import { useCallback, useState } from "react";

import { addSeen, liveSeen, parseSeen, SEEN_KEY, type Seen } from "@/lib/fno/seen";

const todayIst = () => new Date(Date.now() + 19800e3).toISOString().slice(0, 10);

/** Strikes the user opened, remembered in this browser (newest first). */
export function useSeen() {
  const [seen, setSeen] = useState<Seen[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      return liveSeen(parseSeen(localStorage.getItem(SEEN_KEY)), todayIst());
    } catch {
      return [];
    }
  });
  const add = useCallback((s: Seen) => {
    setSeen((list) => {
      const next = addSeen(list, s);
      try {
        localStorage.setItem(SEEN_KEY, JSON.stringify(next));
      } catch {
        // Not remembered in private mode.
      }
      return next;
    });
  }, []);
  return { seen, add };
}
