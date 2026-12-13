"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { Fragment } from "react";

import { money } from "@/lib/format";
import { endpoints, hrefFor, type Quote } from "@/lib/api";
import { useSession } from "@/components/auth/session";
import { changeClass } from "@/components/common/price";
import { useQuotes } from "@/hooks/live";

const INDICES = ["NIFTY50", "BANKNIFTY", "FINNIFTY", "NIFTYMID100", "INDIAVIX"];

function Item({ q, index }: { q: Quote; index: boolean }) {
  const pct = Number(q.change_pct);
  return (
    <Link
      href={hrefFor(q)}
      className="flex items-center gap-2 whitespace-nowrap border-r border-ink-line px-3.5 py-[7px] hover:bg-ink-raised"
    >
      <span className="font-medium text-ink-text">{index ? q.name : q.symbol}</span>
      <span className="font-num text-ink-dim">{money(q.ltp)}</span>
      <span className={`font-num ${changeClass(q.change_pct)}`}>
        {pct >= 0 ? "+" : "−"}
        {Math.abs(pct).toFixed(2)}%
      </span>
    </Link>
  );
}

function Label({ children }: { children: string }) {
  return (
    <span className="flex items-center px-3.5 font-num text-[10px] font-medium tracking-[0.08em] text-ink-warn">
      {children}
    </span>
  );
}

/** Scrolling strip under the header: the main indices, then the user's recently viewed stocks. */
export function TickerTape() {
  const { state } = useSession();
  const signedIn = state.kind === "user";
  const recent = useQuery({ queryKey: ["recent"], queryFn: endpoints.recent, enabled: signedIn });
  const viewed = (recent.data ?? []).filter((s) => !INDICES.includes(s));
  const { data } = useQuotes([...INDICES, ...viewed], 5000, signedIn && recent.isSuccess);
  if (!signedIn || !data || data.quotes.length === 0) return null;

  const indices = data.quotes.filter((q) => INDICES.includes(q.symbol));
  const stocks = data.quotes.filter((q) => !INDICES.includes(q.symbol));
  const one = (
    <>
      <Label>INDICES</Label>
      {indices.map((q) => (
        <Item key={q.symbol} q={q} index />
      ))}
      {stocks.length > 0 && <Label>RECENT</Label>}
      {stocks.map((q) => (
        <Item key={q.symbol} q={q} index={false} />
      ))}
    </>
  );
  // Repeat so the loop is seamless and wider than big screens; the track moves by half.
  const copies = Math.max(1, Math.ceil(14 / data.quotes.length));
  const half = Array.from({ length: copies }, (_, i) => <Fragment key={i}>{one}</Fragment>);
  const seconds = Math.max(30, data.quotes.length * copies * 4);
  return (
    <div className="ticker relative overflow-hidden border-t border-ink-line bg-ink-surface text-[12.5px]">
      <div className="ticker-track flex w-max" style={{ animationDuration: `${seconds}s` }}>
        {half}
        <div aria-hidden inert className="flex">
          {half}
        </div>
      </div>
      <div className="pointer-events-none absolute inset-y-0 left-0 w-7 bg-gradient-to-r from-ink-surface to-transparent" />
      <div className="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-ink-surface to-transparent" />
    </div>
  );
}
