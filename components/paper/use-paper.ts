"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";

import { endpoints } from "@/lib/api";
import { rupees } from "@/lib/format";
import { liveSnapshot, liveTokens } from "@/lib/paper/live";
import type { PaperFill, Snapshot } from "@/lib/paper/types";
import { EXCHANGE, keyOf, MODE } from "@/lib/relay/packet";
import { useActive, useLiveWindow, useStreamWindow } from "@/hooks/live";
import { useTicks } from "@/hooks/use-relay";
import { useToast } from "@/components/paper/toasts";

export const PAPER_KEY = ["paper"] as const;

// Shared by every usePaper() on screen (paper page, chart lines) so a fill is announced once.
const seen = new Set<number>();

export function fillText(f: PaperFill): string {
  return `${f.side === "buy" ? "Bought" : "Sold"} ${f.qty} ${f.symbol} @ ${rupees(f.price)}`;
}

/** The paper wallet. Each call applies new prices on the server (fills happen there), so it
 * polls every 3s while the market is open and the tab is in use, else every minute (never when idle). */
export function usePaper(enabled = true) {
  const live = useLiveWindow();
  const stream = useStreamWindow();
  const active = useActive();
  const toast = useToast();
  const query = useQuery<Snapshot>({
    queryKey: PAPER_KEY,
    queryFn: endpoints.paperSync,
    enabled,
    refetchInterval: live ? 3000 : active ? 60_000 : false,
    staleTime: 0,
  });
  const fills = query.data?.new_fills;
  useEffect(() => {
    for (const f of fills ?? []) {
      if (seen.has(f.id)) continue;
      seen.add(f.id);
      toast({ title: fillText(f), body: `${f.product === "MIS" ? "Intraday" : f.product === "MTF" ? "MTF" : "Delivery"} · charges ${rupees(f.charges)}`, tone: f.side === "buy" ? "good" : "bad" });
    }
  }, [fills, toast]);
  const data = useLivePaper(query.data, stream);
  return { ...query, data };
}

/** The wallet with open rows moved by live ticks between server syncs (display only). */
export function useLivePaper(snap: Snapshot | undefined, enabled: boolean): Snapshot | undefined {
  const tokens = useMemo(() => liveTokens(snap), [snap]);
  const keys = useMemo(() => tokens.map((t) => keyOf(EXCHANGE.nse_cm, t)), [tokens]);
  const { ticks } = useTicks(keys, MODE.ltp, enabled);
  return useMemo(() => (snap && ticks.size ? liveSnapshot(snap, (t) => ticks.get(keyOf(EXCHANGE.nse_cm, t))?.ltp) : snap), [snap, ticks]);
}

export function useRefreshPaper(): () => void {
  const qc = useQueryClient();
  return () => void qc.invalidateQueries({ queryKey: PAPER_KEY });
}
