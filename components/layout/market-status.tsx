"use client";

import { formatDuration } from "@/lib/market";
import { useMarketClock } from "@/hooks/use-market-clock";

/** "Closed · opens in 2d 3h" with a dot; amber when closed, green when open. */
export function MarketStatus() {
  const clock = useMarketClock();
  if (!clock) return <span className="h-4 w-28 animate-pulse rounded bg-ink-soft" />;
  return (
    <span
      title={clock.open ? "NSE cash market is open" : "NSE cash market is closed"}
      className="flex items-center gap-2 whitespace-nowrap text-xs text-ink-muted"
    >
      <span className={`h-[7px] w-[7px] rounded-full ${clock.open ? "animate-pulse bg-ink-up" : "bg-ink-warn"}`} />
      {clock.open ? "Open" : "Closed"}
      <span className="hidden xl:inline">
        · {clock.open ? "closes" : "opens"} in {formatDuration(clock.minutesLeft)}
      </span>
    </span>
  );
}
