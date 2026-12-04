"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";

import { ApiError, endpoints } from "@/lib/api";
import { centre, toBars, withLive, type Bar } from "@/lib/fno/live";
import { useLiveWindow } from "@/hooks/live";

const LIVE_TIMEOUT_MS = 4000;
const POLL_MS = 2000; // Angel allows ~5000 quote calls an hour per key
const LIMIT_PAUSE_MS = 10_000;

/** Angel said "too many requests". */
export function limited(error: unknown): boolean {
  return error instanceof ApiError && error.status === 429;
}

/** The live snapshot, polled every second while the market is open and the tab is visible
 * (every minute otherwise). The strike window follows the ATM strike. */
export function useFnoLive(expiry: string | undefined, depth: string | undefined) {
  const live = useLiveWindow();
  const [around, setAround] = useState<number | undefined>(undefined);
  const q = useQuery({
    queryKey: ["fno-live", expiry ?? "", around ?? 0, depth ?? ""],
    // a stuck request is dropped after 4 s and asked again, so one slow call never freezes the page
    queryFn: ({ signal }) => endpoints.fnoLive({ expiry, around, depth }, AbortSignal.any([signal, AbortSignal.timeout(LIVE_TIMEOUT_MS)])),
    refetchInterval: (query) => (!live ? 60_000 : limited(query.state.error) ? LIMIT_PAUSE_MS : POLL_MS),
    placeholderData: keepPreviousData,
    retry: (count, error) => !limited(error) && count < 1,
    retryDelay: 250,
  });
  const data = q.data;
  if (data) {
    const c = centre(Number(data.spot.ltp), Number(data.strike_step ?? 50));
    if (c !== around) setAround(c);
  }
  return { ...q, live };
}

export function usePrevOi(expiry: string | undefined) {
  return useQuery({
    queryKey: ["fno-oi-prev", expiry],
    queryFn: () => endpoints.fnoPrevOi(expiry ?? ""),
    enabled: !!expiry,
    staleTime: 10 * 60_000,
  });
}

/** 5m candles of the index or a contract, with the live price folded into the last candle. */
export function useFnoChart(contract: string | undefined, price: number | undefined, at: number, live: boolean) {
  const q = useQuery({
    queryKey: ["fno-chart", contract],
    queryFn: () => endpoints.fnoChart(contract ?? ""),
    enabled: !!contract,
    refetchInterval: live ? 5 * 60_000 : false,
    retry: (count, error) => !limited(error) && count < 2,
    staleTime: 60_000,
  });
  const bars: Bar[] = useMemo(() => {
    const base = toBars(q.data?.candles ?? []);
    return live && price ? withLive(base, price, Math.floor(at / 1000)) : base;
  }, [q.data, price, at, live]);
  return { ...q, bars };
}

/** Current time, ticking every second (for "N s old"). */
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(0);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const id = setInterval(tick, ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}
