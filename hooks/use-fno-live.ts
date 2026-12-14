"use client";

import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";

import { ApiError, endpoints } from "@/lib/api";
import { centre, nearAtmTokens, toBars, withLive, type Bar, type LiveSnapshot } from "@/lib/fno/live";
import { unlessStreaming, useLiveWindow, useStreamWindow } from "@/hooks/live";
import { useTicks } from "@/hooks/use-relay";
import { useSim } from "@/components/fno/sim/sim-context";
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
  const stream = useStreamWindow();
  const [around, setAround] = useState<number | undefined>(undefined);
  const streaming = useRef(false);
  const base0 = useRef(false);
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
    // the first load tries harder (slow network), later polls just wait for the next tick
    retry: (count, error) => !limited(error) && count < (base0.current ? 1 : 3),
    retryDelay: (count) => (base0.current ? 250 : 1500 * (count + 1)),
  });
  const base = q.data;
  useEffect(() => {
    base0.current = !!base;
  }, [base]);
  const keys = useMemo(() => (base ? snapshotTokens(base).map(([ex, t]) => keyOf(ex, t)) : []), [base]);
  const t = useTicks(keys, MODE.snap, stream, REPAINT_MS);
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
const chartKey = (contract: string | undefined) => ["fno-chart", contract] as const;
const CHART_KEEP_MS = 10 * 60_000; // a loaded chart opens at once for 10 min (fresh candles follow)

export function useFnoChart(contract: string | undefined, price: number | undefined, at: number, live: boolean) {
  const sim = useSim();
  const q = useQuery({
    queryKey: chartKey(contract),
    queryFn: () => endpoints.fnoChart(contract ?? ""),
    enabled: !!contract && !sim,
    gcTime: CHART_KEEP_MS,
    refetchInterval: live ? 5 * 60_000 : false,
    // a chart is asked for once, so "Angel busy" is waited out (1.5 s, 3 s, 4.5 s) before showing it
    retry: (count, error) => count < (limited(error) ? 3 : 2),
    retryDelay: (count, error) => (limited(error) ? 1500 * (count + 1) : 250),
    staleTime: 60_000,
  });
  // the simulator draws from the replayed day, up to its clock (one minute steps are enough)
  const simMinute = sim ? Math.floor(sim.ts / 60) : 0;
  const simData = useMemo(() => {
    if (!sim || !contract) return undefined;
    return contract === sim.day.p.index_token
      ? { token: contract, kind: "INDEX" as const, candles: sim.day.indexCandles(simMinute * 60, 300), oi: [], greeks: [] }
      : sim.day.optionChart(contract, simMinute * 60);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- rebuilt once a simulated minute
  }, [sim?.day, contract, simMinute]);
  const data = sim ? simData : q.data;
  const bars: Bar[] = useMemo(() => {
    const base = toBars(data?.candles ?? []);
    return live && price ? withLive(base, price, Math.floor(at / 1000)) : base;
  }, [data, price, at, live]);
  return { ...q, data, bars };
}

const PREFETCH_AROUND = 2; // ATM +/- 2 strikes, CE + PE: 10 charts, ~20 Angel calls
const PREFETCH_PAUSE_MS = 300;

/** While the market is open, load the charts of the strikes next to the ATM one by one in the
 * background, so a click opens them at once. A chart the user opens goes first: the next
 * background load waits until no chart is loading. */
export function usePrefetchCharts(snap: LiveSnapshot | undefined, live: boolean) {
  const client = useQueryClient();
  const list = snap ? nearAtmTokens(snap.rows, snap.atm, PREFETCH_AROUND).join(",") : "";
  useEffect(() => {
    if (!live || !list) return;
    let stop = false;
    const pause = () => new Promise((r) => setTimeout(r, PREFETCH_PAUSE_MS));
    (async () => {
      for (const token of list.split(",")) {
        while (!stop && client.isFetching({ queryKey: ["fno-chart"] }) > 0) await pause();
        if (stop) return;
        await client.prefetchQuery({
          queryKey: chartKey(token),
          queryFn: () => endpoints.fnoChart(token),
          // not again for 10 min: coming back to the tab or a new ATM does not reload all ten
          // (a chart that is opened still refreshes itself after a minute)
          staleTime: CHART_KEEP_MS,
          gcTime: CHART_KEEP_MS,
        });
      }
    })();
    return () => {
      stop = true;
    };
  }, [client, list, live]);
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
