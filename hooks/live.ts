"use client";

import { useQuery, type QueryFunctionContext } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { endpoints } from "@/lib/api";
import { idleStore } from "@/lib/idle";
import { isMarketOpen } from "@/lib/market";
import { withTick, type Priced } from "@/lib/relay/overlay";
import type { Mode } from "@/lib/relay/client";
import { EXCHANGE, keyOf, MODE } from "@/lib/relay/packet";
import { useTicks } from "@/hooks/use-relay";

const noop = () => () => {};

/** True after 2 min with no mouse, key or touch on this tab. */
export function useIdle(): boolean {
  return useSyncExternalStore(
    (fn) => idleStore().subscribe(fn),
    () => idleStore().idle(),
    () => false,
  );
}

function useVisible(): boolean {
  return useSyncExternalStore(
    typeof document === "undefined"
      ? noop
      : (fn) => {
          document.addEventListener("visibilitychange", fn);
          return () => document.removeEventListener("visibilitychange", fn);
        },
    () => document.visibilityState === "visible",
    () => false,
  );
}

/** Tab visible and someone is at it. */
export function useActive(): boolean {
  const visible = useVisible();
  const idle = useIdle();
  return visible && !idle;
}

/** True while the market is open (re-checked every 30s). */
export function useMarketOpen(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const check = () => setOpen(isMarketOpen());
    check();
    const id = setInterval(check, 30_000);
    return () => clearInterval(id);
  }, []);
  return open;
}

/** True while the market is open, this tab is visible and not idle. */
export function useLiveWindow(): boolean {
  const open = useMarketOpen();
  const active = useActive();
  return open && active;
}

const nseKey = (x: Priced) => keyOf(EXCHANGE.nse_cm, x.token ?? "");

/** NSE rows (quotes, heatmap cells, movers) with live ticks laid over them while `enabled` and
 * the line streams. `watch` limits which rows get ticks (default: all). LTP mode is the smallest
 * packet (price only); quote mode adds open / high / low and volume. */
export function useTicked<T extends Priced>(rows: T[] | undefined, enabled: boolean, mode: Mode = MODE.quote, watch?: (row: T) => boolean) {
  const keys = useMemo(() => (rows ?? []).filter((x) => x.token && (!watch || watch(x))).map(nseKey), [rows, watch]);
  const t = useTicks(keys, mode, enabled);
  const merged = useMemo(() => rows?.map((x) => withTick(x, t.ticks.get(nseKey(x)))), [rows, t.ticks]);
  return { rows: merged, streaming: t.streaming };
}

/** Query function that, while ticks stream, keeps the cached data (up to `maxAgeMs` old) instead
 * of asking our API. The polling timer keeps running, so polling resumes by itself if the stream stops. */
export function unlessStreaming<T>(
  streaming: boolean,
  { client, queryKey }: QueryFunctionContext,
  fetcher: () => Promise<T>,
  maxAgeMs = Infinity,
): Promise<T> {
  const prev = client.getQueryState<T>(queryKey);
  if (streaming && prev?.data !== undefined && Date.now() - prev.dataUpdatedAt < maxAgeMs) {
    return Promise.resolve(prev.data);
  }
  return fetcher();
}

/** Quotes for up to 100 symbols. While the market is open: live ticks from the relay over the
 * first fetch, or polling every `ms` when the relay is not streaming. */
export function useQuotes(symbols: string[], ms = 3000, enabled = true) {
  const live = useLiveWindow();
  const ref = useRef(false);
  const q = useQuery({
    queryKey: ["quotes", symbols.join(",")],
    queryFn: (ctx) => unlessStreaming(ref.current, ctx, () => endpoints.quotes(symbols)),
    enabled: enabled && symbols.length > 0,
    refetchInterval: live ? ms : false,
    staleTime: live ? 0 : 60_000,
  });
  const t = useTicked(q.data?.quotes, enabled && live);
  useEffect(() => {
    ref.current = t.streaming;
  }, [t.streaming]);
  const data = useMemo(() => (q.data && t.rows ? { ...q.data, quotes: t.rows } : q.data), [q.data, t.rows]);
  return { ...q, data, streaming: t.streaming };
}
