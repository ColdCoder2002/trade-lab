"use client";

import { idleStore } from "@/lib/idle";
import { useIdle, useMarketOpen } from "@/hooks/live";
import { useRelayStatus } from "@/hooks/use-relay";

/** Shown while live updates are paused because nobody touched the tab for 2 min. Only without
 * the live line: its ticks keep flowing while idle, so then nothing is paused. */
export function IdleBanner() {
  const idle = useIdle();
  const open = useMarketOpen();
  const streaming = useRelayStatus() === "up";
  if (!idle || !open || streaming) return null;
  return (
    <button
      type="button"
      role="status"
      data-testid="idle-banner"
      onClick={() => idleStore().touch()}
      className="idle-in fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-full border border-amber-500/40 bg-zinc-950/90 px-4 py-2 text-sm text-amber-300 shadow-lg backdrop-blur md:bottom-6"
    >
      Live prices paused · tap to resume
    </button>
  );
}
