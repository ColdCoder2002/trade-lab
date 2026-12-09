"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useState, useSyncExternalStore } from "react";

import { endpoints } from "@/lib/api";
import { idleStore } from "@/lib/idle";
import { isMarketOpen } from "@/lib/market";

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
