"use client";

import { useMemo } from "react";

import { useQuotes } from "@/hooks/live";
import { useTicks } from "@/hooks/use-relay";
import { f2, findSide, sideLabel, f0, type LiveSnapshot } from "@/lib/fno/live";
import type { Seen } from "@/lib/fno/seen";
import { EXCHANGE, keyOf, MODE } from "@/lib/relay/packet";

const OTHERS = ["BANKNIFTY", "NIFTYNXT50", "NIFTYMID100", "NIFTYIT"];
const LABEL: Record<string, string> = { BANKNIFTY: "BANK NIFTY", NIFTYNXT50: "NIFTY NEXT 50", NIFTYMID100: "MIDCAP 100", NIFTYIT: "NIFTY IT" };

type Item = { key: string; label: string; ltp: string | number | null; pct: number | null; tone?: "ce" | "pe"; onClick?: () => void };

/** Scrolling strip at the top of the F&O page: Nifty, futures, VIX, the strikes the user opened
 * (live) and other indices. Hover stops it. */
export function FnoTape({ snap, seen, onOpen }: { snap: LiveSnapshot; seen: Seen[]; onOpen: (s: Seen) => void }) {
  const others = useQuotes(OTHERS, 5000, true);
  // strikes outside the chain window are not in the snapshot: their own LTP ticks
  const outside = useMemo(() => seen.filter((s) => !findSide(snap.rows, s.token)), [seen, snap.rows]);
  const t = useTicks(
    outside.map((s) => keyOf(EXCHANGE.nse_fo, s.token)),
    MODE.ltp,
    outside.length > 0,
    500,
  );

  const pct = (v: string | null | undefined) => (v === null || v === undefined ? null : Number(v));
  const items: Item[] = [
    { key: "nifty", label: "NIFTY 50", ltp: snap.spot.ltp, pct: pct(snap.spot.change_pct) },
    ...(snap.future ? [{ key: "fut", label: "NIFTY FUT", ltp: snap.future.ltp, pct: pct(snap.future.change_pct) }] : []),
    ...(snap.vix ? [{ key: "vix", label: "INDIA VIX", ltp: snap.vix.ltp, pct: pct(snap.vix.change_pct) }] : []),
    ...seen.map((s): Item => {
      const f = findSide(snap.rows, s.token);
      const tick = t.ticks.get(keyOf(EXCHANGE.nse_fo, s.token));
      return {
        key: s.token,
        label: `${f0(s.strike)} ${sideLabel(s.side)}`,
        ltp: f ? f.q.ltp : (tick?.ltp ?? null),
        pct: f ? pct(f.q.change_pct) : null,
        tone: s.side,
        onClick: () => onOpen(s),
      };
    }),
    ...(others.data?.quotes ?? []).map((q) => ({ key: q.symbol, label: LABEL[q.symbol] ?? q.symbol, ltp: q.ltp, pct: pct(q.change_pct) })),
  ];
  // repeat so the loop is seamless on wide screens
  const loop = Array.from({ length: Math.max(2, Math.ceil(16 / items.length)) }, () => items).flat();
  const seconds = Math.max(30, loop.length * 3);

  return (
    <div className="ticker relative flex-none overflow-hidden border-b border-f-ln bg-f-bar text-[13px]" data-testid="fno-strip">
      <div className="ticker-track flex w-max gap-7 whitespace-nowrap py-2" style={{ animationDuration: `${seconds}s` }}>
        {[...loop, ...loop].map((it, i) => (
          <button
            key={`${it.key}-${i}`}
            type="button"
            onClick={it.onClick}
            disabled={!it.onClick}
            aria-hidden={i >= items.length}
            tabIndex={i >= items.length ? -1 : 0}
            className="flex items-baseline gap-2 enabled:hover:opacity-80 disabled:cursor-default"
          >
            <span className={`text-[12px] font-medium uppercase tracking-[.04em] ${it.tone === "ce" ? "text-f-ce" : it.tone === "pe" ? "text-f-pe" : "text-f-mu"}`}>{it.label}</span>
            <span className="font-fmono font-bold tabular-nums text-f-tx">{it.ltp === null ? "—" : f2(it.ltp)}</span>
            {it.pct !== null && Number.isFinite(it.pct) && (
              <span className={`font-fmono text-[12px] font-medium tabular-nums ${it.pct >= 0 ? "text-f-up" : "text-f-dn"}`}>
                {it.pct >= 0 ? "▲" : "▼"} {Math.abs(it.pct).toFixed(2)}%
              </span>
            )}
          </button>
        ))}
      </div>
      <div className="pointer-events-none absolute inset-y-0 left-0 w-10 bg-gradient-to-r from-f-bar to-transparent" />
      <div className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-f-bar to-transparent" />
    </div>
  );
}
