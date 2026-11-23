"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { endpoints } from "../lib/api";
import { isMarketOpen } from "../lib/market";

/** True while the market is open and this tab is visible (re-checked every 30s). */
export function useLiveWindow(): boolean {
  const [live, setLive] = useState(false);
  useEffect(() => {
    const check = () => setLive(isMarketOpen() && document.visibilityState === "visible");
    check();
    const id = setInterval(check, 30_000);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);
  return live;
}

/** Quotes for up to 100 symbols; polls every `ms` while the market is open. */
export function useQuotes(symbols: string[], ms = 3000, enabled = true) {
  const live = useLiveWindow();
  return useQuery({
    queryKey: ["quotes", symbols.join(",")],
    queryFn: () => endpoints.quotes(symbols),
    enabled: enabled && symbols.length > 0,
    refetchInterval: live ? ms : false,
    staleTime: live ? 0 : 60_000,
  });
}
