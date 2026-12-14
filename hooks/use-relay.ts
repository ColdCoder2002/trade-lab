"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

import { ApiError, endpoints } from "@/lib/api";
import { RelayClient, type Mode, type RelayStatus } from "@/lib/relay/client";
import { quiet } from "@/lib/relay/overlay";
import type { Tick } from "@/lib/relay/packet";

export const QUIET_MS = 30_000; // no tick this long: fall back to polling

let shared: RelayClient | null = null;

export function relay(): RelayClient {
  shared ??= new RelayClient(async () => {
    try {
      return await endpoints.liveTicket();
    } catch (e) {
      // not set up (503), not logged in or no key (4xx): stay on polling; others retry
      if (e instanceof ApiError && e.status !== 0 && e.status !== 429 && (e.status < 500 || e.status === 503)) return null;
      throw e;
    }
  });
  return shared;
}

function latest(joined: string): Map<string, Tick> {
  const out = new Map<string, Tick>();
  for (const k of joined ? joined.split(",") : []) {
    const t = relay().tick(k);
    if (t) out.set(k, t);
  }
  return out;
}

export function useRelayStatus(): RelayStatus {
  return useSyncExternalStore(
    (fn) => relay().onStatus(fn),
    () => relay().getStatus(),
    () => "off",
  );
}

/** Live ticks for these keys ("exchange:token") in at least `mode` while `enabled`. Re-renders
 * at most once a frame, or once every `minGapMs` for heavy pages. `streaming` is true while the
 * line is up and these keys are not quiet. */
export function useTicks(keys: string[], mode: Mode, enabled: boolean, minGapMs = 0) {
  const status = useRelayStatus();
  const [version, setVersion] = useState(0);
  const [isQuiet, setQuiet] = useState(false);
  const joined = keys.join(",");

  useEffect(() => {
    if (!enabled || !joined) return;
    const seen = { since: Date.now(), last: 0 };
    const check = () => setQuiet(quiet(seen.last, seen.since, Date.now(), QUIET_MS));
    let frame = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const paint = () => {
      frame = 0;
      timer = null;
      setVersion((v) => v + 1);
      check();
    };
    const unsub = relay().subscribe(joined.split(","), mode, () => {
      seen.last = Date.now();
      if (frame || timer) return;
      if (minGapMs > 0) timer = setTimeout(() => (frame = requestAnimationFrame(paint)), minGapMs);
      else frame = requestAnimationFrame(paint);
    });
    const clock = setInterval(check, 5000);
    return () => {
      unsub();
      clearInterval(clock);
      if (frame) cancelAnimationFrame(frame);
      if (timer) clearTimeout(timer);
    };
  }, [joined, mode, enabled, minGapMs]);

  // `version` changes on every batch of ticks, so this re-reads the newest ones
  const ticks = useMemo(() => {
    void version;
    return latest(joined);
  }, [joined, version]);

  const streaming = enabled && !!joined && status === "up" && !isQuiet;
  return { ticks, streaming, status };
}
