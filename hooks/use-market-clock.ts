"use client";

import { useEffect, useState } from "react";

import { marketClock, type MarketClock } from "@/lib/market";

/** Market clock refreshed every 30s; null until mounted (avoids hydration mismatch). */
export function useMarketClock(): MarketClock | null {
  const [clock, setClock] = useState<MarketClock | null>(null);
  useEffect(() => {
    const tick = () => setClock(marketClock());
    tick();
    const id = setInterval(tick, 30_000);
    return () => clearInterval(id);
  }, []);
  return clock;
}
