"use client";

import { useCallback, useState } from "react";

import { useSim } from "@/components/fno/sim/sim-context";
import { addSeen, liveSeen, parseSeen, SEEN_KEY, type Seen } from "@/lib/fno/seen";

const todayIst = () => new Date(Date.now() + 19800e3).toISOString().slice(0, 10);

/** Strikes the user opened, remembered in this browser (newest first). */
export function useSeen() {
  // the simulator's strikes are for that replayed day only: never remembered
  const sim = useSim() !== null;
  const [seen, setSeen] = useState<Seen[]>(() => {
    if (sim || typeof window === "undefined") return [];
    try {
      return liveSeen(parseSeen(localStorage.getItem(SEEN_KEY)), todayIst());
    } catch {
      return [];
    }
  });
  const add = useCallback((s: Seen) => {
    setSeen((list) => {
      const next = addSeen(list, s);
      if (sim) return next;
      try {
        localStorage.setItem(SEEN_KEY, JSON.stringify(next));
      } catch {
        // Not remembered in private mode.
      }
      return next;
    });
  }, [sim]);
  return { seen, add };
}
