"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef } from "react";

import { useToast } from "@/components/paper/toasts";
import { endpoints } from "@/lib/api";
import type { ChainRow } from "@/lib/fno/live";
import {
  chainPrices,
  dayPnl,
  needsWatch,
  optionName,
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
const TOUCH_GAP_MS = 5_000; // at most one "a level was reached" check per 5 s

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
export function useFnoPaper(rows: ChainRow[], live: boolean) {
  const qc = useQueryClient();
  const toast = useToast();
  const query = useQuery<FnoPaper>({
    queryKey: FNO_PAPER_KEY,
    queryFn: endpoints.fnoPaperSync,
    refetchInterval: (q) => (live && needsWatch(q.state.data) ? WATCH_MS : false),
    staleTime: 5_000,
  });
  const paper = query.data;
  const prices = useMemo(() => chainPrices(rows), [rows]);

  const last = useRef(0);
  const { refetch, isFetching } = query;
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
      if (primed) toast({ title: fillText(o), body: o.product === "MIS" ? "Intraday" : "Overnight", tone: o.side === "buy" ? "good" : "bad" });
    }
    primed = true;
  }, [paper, toast]);

  const put = (snap: FnoPaper) => qc.setQueryData(FNO_PAPER_KEY, snap);
  // A change drops any background sync still on its way, so an older answer cannot
  // overwrite the newer one; after a refusal the page asks again for the true state.
  const change = {
    onMutate: () => qc.cancelQueries({ queryKey: FNO_PAPER_KEY }),
    onError: () => void qc.invalidateQueries({ queryKey: FNO_PAPER_KEY }),
  };
  const place = useMutation({ mutationFn: (req: FnoOrderRequest) => endpoints.fnoPaperPlace(req), ...change, onSuccess: (r) => put(r.snapshot) });
  const cancel = useMutation({ mutationFn: (id: number) => endpoints.fnoPaperCancel(id), ...change, onSuccess: put });
  const exit = useMutation({
    mutationFn: ({ token, product }: { token: string; product: FnoProduct }) => endpoints.fnoPaperExit(token, product),
    ...change,
    onSuccess: (r) => put(r.snapshot),
  });
  const reset = useMutation({ mutationFn: endpoints.fnoPaperReset, ...change, onSuccess: put });
  const exits = useMutation({ mutationFn: (body: FnoExits) => endpoints.fnoPaperExits(body), ...change, onSuccess: put });
  const modify = useMutation({
    mutationFn: ({ id, price }: { id: number; price: string | null }) => endpoints.fnoPaperModify(id, price),
    ...change,
    onSuccess: (r) => put(r.snapshot),
  });

  const pnl = useMemo(() => dayPnl(paper, prices), [paper, prices]);
  return { query, paper, prices, pnl, place, cancel, exit, reset, exits, modify };
}

export type FnoPaperApi = ReturnType<typeof useFnoPaper>;
