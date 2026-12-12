"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";

import { useSim } from "@/components/fno/sim/sim-context";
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
  const sim = useSim();
  const query = useQuery<FnoLevels>({
    queryKey: ["fno-levels"],
    queryFn: () => endpoints.fnoLevels(vix.current),
    staleTime: 60_000,
    refetchInterval: live ? () => untilNextBar(Date.now()) : false,
    retry: 1,
    enabled: !sim,
  });
  // the simulator: the levels as they stood at its clock
  const simBar = sim ? Math.floor(sim.ts / 300) : 0;
  const simLevels = useMemo(() => sim?.day.levels(simBar * 300), [sim?.day, simBar]);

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
  return { data: sim ? simLevels : query.data, error: sim ? null : query.error, on, toggle };
}
