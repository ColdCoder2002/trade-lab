"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef } from "react";

import { useToast } from "@/components/paper/toasts";
import { useSim } from "@/components/fno/sim/sim-context";
import { useStreamWindow } from "@/hooks/live";
import { useTicks } from "@/hooks/use-relay";
import { EXCHANGE, keyOf, MODE } from "@/lib/relay/packet";
import { PAPER_CLIENT } from "@/lib/api";
import type { ChainRow } from "@/lib/fno/live";
import {
  chainPrices,
  dayPnl,
  needsWatch,
  optionName,
  outsideTokens,
  roleLabel,
  touched,
  type FnoExits,
  type FnoOrder,
  type FnoOrderRequest,
  type FnoPaper,
  type FnoProduct,
} from "@/lib/fno/paper";

export const FNO_PAPER_KEY = ["fno-paper"] as const;
const WATCH_MS = 60_000; // something pending: the server replays the last minutes
const SIM_WATCH_MS = 15_000; // the simulator clock runs fast: replay more often
const TOUCH_GAP_MS = 5_000; // at most one "a level was reached" check per 5 s
const OUTSIDE_REPAINT_MS = 250; // same pace as the chain

// Shared by every useFnoPaper() on screen so a fill is announced once.
const seen = new Set<number>();
let primed = false;

function fillText(o: FnoOrder): string {
  const what = roleLabel(o.role);
  const verb = o.side === "buy" ? "Bought" : "Sold";
  return `${what ? `${what}: ` : ""}${verb} ${o.qty} ${optionName(o.strike, o.opt)} @ ₹${o.fill_price}`;
}

/** The F&O paper wallet. Fills happen on the server; it is asked when the page opens, when a
 * live price reaches a pending level, and once a minute while something is pending or open. */
/** 0 before the 15:15 square-off, 1 after it, 2 at the close. */
export function simStage(ts: number, squareOff: number, close: number): number {
  return ts >= close ? 2 : ts >= squareOff ? 1 : 0;
}

export function useFnoPaper(rows: ChainRow[], live: boolean) {
  const qc = useQueryClient();
  const toast = useToast();
  const sim = useSim();
  const client = sim?.paper ?? PAPER_CLIENT;
  const key = client.key;
  const query = useQuery<FnoPaper>({
    queryKey: key,
    queryFn: client.sync,
    refetchInterval: (q) =>
      live && needsWatch(q.state.data)
        ? sim
          ? SIM_WATCH_MS
          : WATCH_MS
        : false,
    staleTime: 5_000,
  });
  const paper = query.data;
  const chain = useMemo(() => chainPrices(rows), [rows]);
  // positions / orders outside the chain window (e.g. another expiry): their own LTP ticks
  const stream = useStreamWindow();
  const outside = useMemo(() => outsideTokens(paper, chain), [paper, chain]);
  const keys = useMemo(() => outside.map((t) => keyOf(EXCHANGE.nse_fo, t)), [outside]);
  const t = useTicks(keys, MODE.ltp, stream && !sim && keys.length > 0, OUTSIDE_REPAINT_MS);
  const prices = useMemo(() => {
    if (t.ticks.size === 0) return chain;
    const out = new Map(chain);
    for (const tok of outside) {
      const ltp = t.ticks.get(keyOf(EXCHANGE.nse_fo, tok))?.ltp;
      if (ltp !== undefined && ltp > 0) out.set(tok, ltp);
    }
    return out;
  }, [chain, outside, t.ticks]);

  const last = useRef(0);
  const { refetch, isFetching } = query;

  // Simulator: its clock can run past 15:15 and the close between two watch refreshes (60x
  // speed = 15 simulated minutes per refresh), so ask the server as each one is crossed.
  const stage = sim
    ? simStage(sim.ts, sim.day.p.square_off_ts, sim.day.p.close_ts)
    : 0;
  useEffect(() => {
    if (stage > 0) void refetch();
  }, [stage, refetch]);
  useEffect(() => {
    if (!live || !paper || isFetching) return;
    if (Date.now() - last.current < TOUCH_GAP_MS) return;
    if (!touched(paper.orders, prices)) return;
    last.current = Date.now();
    void refetch();
  }, [live, paper, prices, isFetching, refetch]);

  useEffect(() => {
    if (!paper) return;
    for (const o of paper.orders) {
      if (o.status !== "FILLED" || seen.has(o.id)) continue;
      seen.add(o.id);
      if (primed)
        toast({
          title: fillText(o),
          body: o.product === "MIS" ? "Intraday" : "Overnight",
          tone: o.side === "buy" ? "good" : "bad",
        });
    }
    primed = true;
  }, [paper, toast]);

  const put = (snap: FnoPaper) => qc.setQueryData(key, snap);
  // A change drops any background sync still on its way, so an older answer cannot
  // overwrite the newer one; after a refusal the page asks again for the true state.
  const change = {
    onMutate: () => qc.cancelQueries({ queryKey: key }),
    onError: () => void qc.invalidateQueries({ queryKey: key }),
  };
  const place = useMutation({
    mutationFn: (req: FnoOrderRequest) => client.place(req),
    ...change,
    onSuccess: (r) => put(r.snapshot),
  });
  const cancel = useMutation({
    mutationFn: (id: number) => client.cancel(id),
    ...change,
    onSuccess: put,
  });
  const exit = useMutation({
    mutationFn: ({ token, product }: { token: string; product: FnoProduct }) =>
      client.exit(token, product),
    ...change,
    onSuccess: (r) => put(r.snapshot),
  });
  const reset = useMutation({
    mutationFn: () => (client.reset ? client.reset() : Promise.reject(new Error("This wallet has no reset."))),
    ...change,
    onSuccess: put,
  });
  const exits = useMutation({
    mutationFn: (body: FnoExits) => client.exits(body),
    ...change,
    onSuccess: put,
  });
  const modify = useMutation({
    mutationFn: ({ id, price }: { id: number; price: string | null }) =>
      client.modify(id, price),
    ...change,
    onSuccess: (r) => put(r.snapshot),
  });

  const convert = useMutation({
    mutationFn: (token: string) =>
      client.convert ? client.convert(token) : Promise.reject(new Error("Not available here.")),
    ...change,
    onSuccess: put,
  });

  const pnl = useMemo(() => dayPnl(paper, prices), [paper, prices]);
  return {
    query,
    paper,
    prices,
    pnl,
    place,
    cancel,
    exit,
    reset,
    exits,
    convert,
    canConvert: !!client.convert,
    modify,
    client,
  };
}

export type FnoPaperApi = ReturnType<typeof useFnoPaper>;
