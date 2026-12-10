"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";

import { ApiError, endpoints } from "@/lib/api";
import { centre, toBars, withLive, type Bar } from "@/lib/fno/live";
import { unlessStreaming, useLiveWindow } from "@/hooks/live";
import { useTicks } from "@/hooks/use-relay";
import { liveSnapshot, snapshotTokens } from "@/lib/fno/tick-chain";
import { keyOf, MODE } from "@/lib/relay/packet";

const LIVE_TIMEOUT_MS = 4000;
const POLL_MS = 2000; // Angel allows ~5000 quote calls an hour per key
const LIMIT_PAUSE_MS = 10_000;

/** Angel said "too many requests". */
export function limited(error: unknown): boolean {
  return error instanceof ApiError && error.status === 429;
}

/** Repaint the chain at most this often: every tick re-prices ~40 options (IV + Greeks). */
const REPAINT_MS = 250;
/** While ticks flow, ask our API again only after this long (or when the ATM strike moves). */
const SAFETY_MS = 5 * 60_000;

/** The live snapshot: fetched once, then moved by Angel ticks in the browser (prices, OI, depth,
 * IV, Greeks, summary). Without ticks it is polled every 2 s while the market is open and the
 * tab is in use. The strike window follows the ATM strike. */
export function useFnoLive(expiry: string | undefined, depth: string | undefined) {
  const live = useLiveWindow();
  const [around, setAround] = useState<number | undefined>(undefined);
  const streaming = useRef(false);
  const q = useQuery({
    queryKey: ["fno-live", expiry ?? "", around ?? 0, depth ?? ""],
    // a stuck request is dropped after 4 s and asked again, so one slow call never freezes the page
    queryFn: (ctx) =>
      unlessStreaming(
        streaming.current,
        ctx,
        () => endpoints.fnoLive({ expiry, around, depth }, AbortSignal.any([ctx.signal, AbortSignal.timeout(LIVE_TIMEOUT_MS)])),
        SAFETY_MS,
      ),
    refetchInterval: (query) => (!live ? false : limited(query.state.error) ? LIMIT_PAUSE_MS : POLL_MS),
    placeholderData: keepPreviousData,
    retry: (count, error) => !limited(error) && count < 1,
    retryDelay: 250,
  });
  const base = q.data;
  const keys = useMemo(() => (base ? snapshotTokens(base).map(([ex, t]) => keyOf(ex, t)) : []), [base]);
  const t = useTicks(keys, MODE.snap, live, REPAINT_MS);
  useEffect(() => {
    streaming.current = t.streaming;
  }, [t.streaming]);
  const { data, tickAt } = useMemo(() => {
    if (!base || t.ticks.size === 0) return { data: base, tickAt: 0 };
    const at = Math.max(...[...t.ticks.values()].map((x) => x.at));
    return { data: liveSnapshot(base, (ex, tok) => t.ticks.get(keyOf(ex, tok)), at), tickAt: at };
  }, [base, t.ticks]);
  if (data) {
    const c = centre(Number(data.spot.ltp), Number(data.strike_step ?? 50));
    if (c !== around) setAround(c);
  }
  return { ...q, data, live, streaming: t.streaming, updatedAt: Math.max(q.dataUpdatedAt, tickAt) };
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
    // a chart is asked for once, so "Angel busy" is waited out (1.5 s, 3 s, 4.5 s) before showing it
    retry: (count, error) => count < (limited(error) ? 3 : 2),
    retryDelay: (count, error) => (limited(error) ? 1500 * (count + 1) : 250),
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
