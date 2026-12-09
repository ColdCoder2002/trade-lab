"use client";

import { idleStore } from "@/lib/idle";
import { useIdle, useMarketOpen } from "@/hooks/live";

/** Shown while live updates are paused because nobody touched the tab for 2 min. */
export function IdleBanner() {
  const idle = useIdle();
  const open = useMarketOpen();
  if (!idle || !open) return null;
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
