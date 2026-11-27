"use client";

import { AnimatePresence } from "motion/react";
import { createContext, useCallback, useContext, useMemo, useState } from "react";

import { newTicket } from "@/lib/paper/ticket";
import type { OrderKind, OrderRequest, PaperOrder, Product, Side } from "@/lib/paper/types";
import { OrderTicket, type TicketProps } from "@/components/paper/order-ticket";

export type TicketOpen = {
  symbol: string;
  side: Side;
  name?: string;
  product?: Product;
  kind?: OrderKind;
  price?: string;
  trigger?: string;
  qty?: number;
  source?: OrderRequest["source"];
  journalEntryId?: number;
  stopPct?: string; // prefill the stop-loss as % below / above the entry
  targetPct?: string;
};

type Ctx = { open: (t: TicketOpen) => void; modify: (o: PaperOrder) => void };
const TicketCtx = createContext<Ctx>({ open: () => {}, modify: () => {} });

export function useTicket(): Ctx {
  return useContext(TicketCtx);
}

/** One order ticket for the whole app: stock page, watchlist, pro chart and the paper page. */
export function TicketProvider({ children }: { children: React.ReactNode }) {
  const [props, setProps] = useState<Omit<TicketProps, "onClose"> | null>(null);
  const [key, setKey] = useState(0);
  const open = useCallback((t: TicketOpen) => {
    const base = newTicket(t.symbol.toUpperCase(), t.side, t.product ?? "CNC");
    setKey((k) => k + 1);
    setProps({
      initial: {
        ...base,
        kind: t.kind ?? (t.price ? "LIMIT" : "MARKET"),
        price: t.price ?? "",
        trigger: t.trigger ?? "",
        qty: String(t.qty ?? 1),
        legMode: "pct",
        useStop: !!t.stopPct,
        stop: t.stopPct ?? "",
        useTarget: !!t.targetPct,
        target: t.targetPct ?? "",
      },
      name: t.name,
      source: t.source,
      journalEntryId: t.journalEntryId,
    });
  }, []);
  const modify = useCallback((o: PaperOrder) => {
    const base = newTicket(o.symbol, o.side, o.product);
    setKey((k) => k + 1);
    setProps({
      editing: o,
      initial: {
        ...base,
        kind: o.kind,
        qty: String(o.qty),
        price: o.price ?? "",
        trigger: o.trigger ?? "",
        legMode: "price",
        useTarget: !!o.target,
        target: o.target ?? "",
        useStop: !!o.stop,
        stop: o.stop ?? "",
      },
    });
  }, []);
  const close = useCallback(() => setProps(null), []);
  const value = useMemo(() => ({ open, modify }), [open, modify]);
  return (
    <TicketCtx.Provider value={value}>
      {children}
      <AnimatePresence>{props && <OrderTicket key={key} {...props} onClose={close} />}</AnimatePresence>
    </TicketCtx.Provider>
  );
}

/** Compact B / S buttons that open the ticket. */
export function TradeButtons({ symbol, name, size = "md", className = "" }: { symbol: string; name?: string; size?: "sm" | "md" | "lg"; className?: string }) {
  const { open } = useTicket();
  const pad = size === "sm" ? "h-6 w-6 text-[11px]" : size === "lg" ? "py-2.5 text-base" : "px-3 py-1.5 text-sm";
  return (
    <span className={`${size === "lg" ? "grid grid-cols-2 gap-2" : "inline-flex gap-1"} ${className}`}>
      <button
        type="button"
        title={`Buy ${symbol} (paper)`}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          open({ symbol, side: "buy", name });
        }}
        className={`${pad} rounded-lg bg-emerald-600 font-semibold on-accent hover:bg-emerald-500`}
      >
        {size === "sm" ? "B" : "Buy"}
      </button>
      <button
        type="button"
        title={`Sell ${symbol} (paper)`}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          open({ symbol, side: "sell", name });
        }}
        className={`${pad} rounded-lg bg-red-600 font-semibold on-accent hover:bg-red-500`}
      >
        {size === "sm" ? "S" : "Sell"}
      </button>
    </span>
  );
}
