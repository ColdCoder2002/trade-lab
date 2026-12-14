"use client";

import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef } from "react";

import { endpoints } from "@/lib/api";
import { pick, type Mover, type MoverTab, type Universe } from "@/lib/movers";
import type { Mode } from "@/lib/relay/client";
import { unlessStreaming, useLiveWindow, useStreamWindow, useTicked } from "@/hooks/live";

/** Lists up to this size get every row live and are ranked in the browser. */
export const ALL_LIVE_MAX = 100;
/** Bigger lists: only the top rows of the server's ranking get ticks (saves phone data). */
export const TOP_LIVE = 50;
const RANK_MS = 15_000;
const SAFETY_MS = 5 * 60_000;

/** A universe's movers with live prices. Small lists stop asking our API while ticks flow;
 * big ones keep the 15 s server ranking. */
export function useLiveMovers(universe: Universe, tab: MoverTab, mode: Mode) {
  const live = useLiveWindow();
  const stream = useStreamWindow();
  const streaming = useRef(false);
  const q = useQuery({
    queryKey: ["movers", universe],
    queryFn: (ctx) => unlessStreaming(streaming.current, ctx, () => endpoints.movers(universe), SAFETY_MS),
    refetchInterval: live ? RANK_MS : false,
    staleTime: 30_000,
  });
  const rows = q.data?.rows;
  const small = (rows?.length ?? 0) <= ALL_LIVE_MAX;
  const top = useMemo(() => new Set(small ? [] : pick(rows ?? [], tab).slice(0, TOP_LIVE).map((r) => r.symbol)), [rows, tab, small]);
  const watch = useCallback((r: Mover) => small || top.has(r.symbol), [small, top]);
  const t = useTicked(rows, stream, mode, watch);
  useEffect(() => {
    streaming.current = small && t.streaming;
  }, [small, t.streaming]);
  return { ...q, rows: t.rows ?? [], streaming: t.streaming };
}
