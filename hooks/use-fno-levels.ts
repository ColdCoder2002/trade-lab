"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { endpoints } from "@/lib/api";
import { parseGroups, untilNextBar, type FnoLevels, type LevelGroup } from "@/lib/fno/levels";

const GROUPS_KEY = "tl.fno.levels.v1";

/** Today's levels, fetched on open and again just after each 5-minute candle closes
 * while the market is live. `vixPct` (India VIX change %) is read at fetch time only. */
export function useFnoLevels(live: boolean, vixPct: string | null) {
  const vix = useRef(vixPct);
  useEffect(() => {
    vix.current = vixPct;
  }, [vixPct]);
  const query = useQuery<FnoLevels>({
    queryKey: ["fno-levels"],
    queryFn: () => endpoints.fnoLevels(vix.current),
    staleTime: 60_000,
    refetchInterval: live ? () => untilNextBar(Date.now()) : false,
    retry: 1,
  });

  const [on, setOnState] = useState<LevelGroup[]>(() => {
    try {
      return parseGroups(localStorage.getItem(GROUPS_KEY));
    } catch {
      return parseGroups(null);
    }
  });
  const toggle = (g: LevelGroup) => {
    const next = on.includes(g) ? on.filter((x) => x !== g) : [...on, g];
    setOnState(next);
    try {
      localStorage.setItem(GROUPS_KEY, JSON.stringify(next));
    } catch {
      // Not remembered in private mode.
    }
  };
  return { data: query.data, error: query.error, on, toggle };
}
