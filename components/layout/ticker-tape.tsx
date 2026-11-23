"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";

import { money } from "@/lib/format";
import { endpoints, hrefFor } from "@/lib/api";
import { useSession } from "@/components/auth/session";
import { changeClass } from "@/components/common/price";
import { useQuotes } from "@/hooks/live";

const FALLBACK = ["NIFTY50", "BANKNIFTY", "FINNIFTY", "NIFTYIT", "INDIAVIX"];

/** Scrolling strip of the user's recently viewed stocks (indices until they view some). */
export function TickerTape() {
  const { state } = useSession();
  const signedIn = state.kind === "user";
  const recent = useQuery({
    queryKey: ["recent"],
    queryFn: endpoints.recent,
    enabled: signedIn,
  });
  const symbols = recent.data && recent.data.length > 0 ? recent.data : FALLBACK;
  const { data } = useQuotes(symbols, 5000, signedIn && recent.isSuccess);
  if (!signedIn || !data || data.quotes.length === 0) return null;

  const items = data.quotes;
  // Repeat so the loop is seamless and wide enough on big screens.
  const loop = [...items, ...items, ...items, ...items].slice(0, Math.max(items.length * 2, 16));
  const seconds = Math.max(20, loop.length * 3);
  return (
    <div className="ticker relative overflow-hidden border-b border-zinc-900 bg-zinc-950/80 text-xs">
      <div
        className="ticker-track flex w-max gap-8 whitespace-nowrap py-1.5"
        style={{ animationDuration: `${seconds}s` }}
      >
        {[...loop, ...loop].map((q, i) => (
          <Link key={`${q.symbol}-${i}`} href={hrefFor(q)} className="flex items-center gap-2 hover:text-white">
            <span className="font-medium text-zinc-300">{q.symbol}</span>
            <span className="tabular-nums text-zinc-400">{money(q.ltp)}</span>
            <span className={`tabular-nums ${changeClass(q.change_pct)}`}>
              {Number(q.change_pct) >= 0 ? "▲" : "▼"} {Math.abs(Number(q.change_pct)).toFixed(2)}%
            </span>
          </Link>
        ))}
      </div>
      <div className="pointer-events-none absolute inset-y-0 left-0 w-10 bg-gradient-to-r from-zinc-950 to-transparent" />
      <div className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-zinc-950 to-transparent" />
    </div>
  );
}
