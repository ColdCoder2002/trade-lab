"use client";

/** Home page sections under the heatmap: recently viewed, top movers (with a "see all" page),
 * products and tools, the paper portfolio and the first watchlist. */

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { changeClass, Skeleton } from "@/components/common/price";
import { PAPER_KEY, useLivePaper } from "@/components/paper/use-paper";
import { useActive, useLiveWindow, useQuotes } from "@/hooks/live";
import { endpoints, type Quote } from "@/lib/api";
import { money, rupees } from "@/lib/format";
import { pick, UNIVERSES, type Mover, type Universe } from "@/lib/movers";
import { MODE } from "@/lib/relay/packet";
import { useLiveMovers } from "@/hooks/use-live-movers";

const initials = (s: string) => s.replace(/[^A-Z0-9]/gi, "").slice(0, 2).toUpperCase();
const pctText = (v: string) => `${Number(v) >= 0 ? "+" : ""}${Number(v).toFixed(2)}%`;

function Logo({ symbol }: { symbol: string }) {
  return <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-zinc-800 text-sm font-semibold text-emerald-300">{initials(symbol)}</span>;
}

export function RecentlyViewed() {
  const recent = useQuery({ queryKey: ["recent"], queryFn: endpoints.recent, staleTime: 30_000 });
  const symbols = (recent.data ?? []).slice(0, 10);
  const quotes = useQuotes(symbols, 5000, symbols.length > 0);
  const by = new Map((quotes.data?.quotes ?? []).map((q) => [q.symbol, q]));
  if (!recent.isLoading && symbols.length === 0) return null;
  return (
    <section aria-label="Recently viewed">
      <h2 className="text-xl font-semibold">Recently viewed</h2>
      <div className="-mx-1 mt-3 flex gap-3 overflow-x-auto px-1 pb-2">
        {recent.isLoading && Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-36 w-44 shrink-0" />)}
        {symbols.map((s) => {
          const q = by.get(s);
          return (
            <Link key={s} href={`/stock/${encodeURIComponent(s)}`} className="w-44 shrink-0 rounded-2xl border border-zinc-800 bg-zinc-950/60 p-4 transition hover:-translate-y-0.5 hover:border-zinc-600">
              <Logo symbol={s} />
              <p className="mt-3 truncate font-semibold">{s}</p>
              <p className="text-sm tabular-nums text-zinc-400">{q ? `₹${money(q.ltp)}` : "—"}</p>
              <p className={`text-sm tabular-nums ${q ? changeClass(q.change_pct) : "text-zinc-500"}`}>{q ? pctText(q.change_pct) : ""}</p>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

function MoverCard({ m }: { m: Mover }) {
  const up = Number(m.change_pct) >= 0;
  return (
    <Link href={`/stock/${encodeURIComponent(m.symbol)}`} className="flex h-full flex-col justify-between gap-4 rounded-2xl border border-zinc-800 bg-zinc-950/60 p-4 transition hover:-translate-y-0.5 hover:border-zinc-600">
      <span className="flex items-start gap-3">
        <Logo symbol={m.symbol} />
        <span className="min-w-0">
          <span className="block truncate font-semibold">{m.name}</span>
          <span className="block truncate text-xs text-zinc-500">
            {m.symbol}
            {m.industry ? ` · ${m.industry}` : ""}
          </span>
        </span>
      </span>
      <span className="flex items-baseline justify-between gap-2 tabular-nums">
        <span className="font-semibold">₹{money(m.ltp)}</span>
        <span className={`text-sm ${changeClass(m.change_pct)}`}>
          {up ? "▲" : "▼"} {pctText(m.change_pct)}
        </span>
      </span>
    </Link>
  );
}

export function TopMovers() {
  const [side, setSide] = useState<"gainers" | "losers">("gainers");
  const [universe, setUniverse] = useState<Universe>("large");
  const q = useLiveMovers(universe, side, MODE.ltp);
  const rows = pick(q.rows, side).slice(0, 8);
  const chip = (on: boolean) => `rounded-full border px-4 py-1.5 text-sm transition ${on ? "border-sky-500 bg-sky-600 text-white" : "border-zinc-700 text-zinc-300 hover:border-zinc-500"}`;
  return (
    <section aria-label="Top movers">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">Top movers</h2>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" aria-pressed={side === "gainers"} onClick={() => setSide("gainers")} className={chip(side === "gainers")}>
            Gainers
          </button>
          <button type="button" aria-pressed={side === "losers"} onClick={() => setSide("losers")} className={chip(side === "losers")}>
            Losers
          </button>
          <select aria-label="Market cap" value={universe} onChange={(e) => setUniverse(e.target.value as Universe)} className="rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm text-zinc-200 outline-none focus:border-sky-500">
            {UNIVERSES.map((u) => (
              <option key={u.id} value={u.id}>
                {u.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {q.isLoading && Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-32" />)}
        {rows.map((m) => (
          <MoverCard key={m.symbol} m={m} />
        ))}
      </div>
      {!q.isLoading && rows.length === 0 && <p className="mt-3 rounded-2xl border border-zinc-800 p-6 text-center text-sm text-zinc-500">{q.error ? (q.error as Error).message : "Nothing here right now."}</p>}
      <a href={`/movers?u=${universe}&tab=${side}`} target="_blank" rel="noopener" className="mt-3 block rounded-2xl border border-zinc-800 py-2.5 text-center text-sm font-medium text-sky-300 hover:bg-zinc-900/60">
        See all {side === "gainers" ? "gainers" : "losers"} ↗
      </a>
    </section>
  );
}

/** 24x24 line icons (stroke paths). */
const ICON: Record<string, string> = {
  candles: "M7 3v4M7 15v6M17 3v8M17 19v2M5 7h4v8H5zM15 11h4v8h-4z",
  radar: "M12 12l6-6M21 12a9 9 0 1 1-9-9M16.5 12A4.5 4.5 0 1 1 12 7.5",
  flask: "M9 3h6M10 3v6L4.5 19a1.5 1.5 0 0 0 1.3 2h12.4a1.5 1.5 0 0 0 1.3-2L14 9V3M7 15h10",
  bars: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  case: "M3 8h18v12H3zM8 8V5h8v3M3 13h18",
  book: "M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11",
  grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  star: "M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z",
};

const TOOLS = [
  { href: "/backtest/patterns", label: "Candle backtest", icon: "candles" },
  { href: "/patterns", label: "Candle patterns", icon: "radar" },
  { href: "/backtest", label: "Backtest", icon: "flask" },
  { href: "/board", label: "Signals", icon: "bars" },
  { href: "/paper", label: "Paper trading", icon: "case" },
  { href: "/journal", label: "Journal", icon: "book" },
  { href: "/sectors", label: "Sectors", icon: "grid" },
  { href: "/watchlist", label: "Watchlist", icon: "star" },
];

export function Tools() {
  return (
    <section aria-label="Products and tools">
      <h2 className="text-xl font-semibold">Products and tools</h2>
      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {TOOLS.map(({ href, label, icon }) => (
          <Link key={href} href={href} className="flex flex-col items-center gap-2 rounded-2xl border border-zinc-800 bg-zinc-950/60 px-3 py-5 text-center transition hover:border-zinc-600">
            <svg viewBox="0 0 24 24" className="h-6 w-6 text-sky-400" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d={ICON[icon]} />
            </svg>
            <span className="text-sm font-medium">{label}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}

export function Investments() {
  const active = useActive();
  const live = useLiveWindow();
  const q = useQuery({ queryKey: PAPER_KEY, queryFn: endpoints.paperSync, refetchInterval: active ? 60_000 : false });
  const h = useLivePaper(q.data, live)?.holdings ?? [];
  const invested = h.reduce((a, x) => a + Number(x.invested), 0);
  const value = h.reduce((a, x) => a + Number(x.value ?? x.invested), 0);
  const day = h.reduce((a, x) => a + Number(x.day_change), 0);
  const total = value - invested;
  const pct = (v: number, base: number) => (base ? ` (${v >= 0 ? "+" : ""}${((v / base) * 100).toFixed(2)}%)` : "");
  return (
    <section aria-label="Your investments" className="rounded-2xl border border-zinc-800 bg-zinc-950/60 p-5">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Your investments</h2>
        <Link href="/paper" className="text-sm text-sky-300 hover:underline">
          Holdings →
        </Link>
      </div>
      {q.isLoading ? (
        <Skeleton className="mt-4 h-32" />
      ) : h.length === 0 ? (
        <p className="mt-4 text-sm text-zinc-500">No paper holdings yet.</p>
      ) : (
        <>
          <p className="mt-3 text-3xl font-semibold tabular-nums">{rupees(value)}</p>
          <dl className="mt-4 space-y-3 text-sm">
            <div className="flex justify-between">
              <dt className="text-zinc-400">1D returns</dt>
              <dd className={`tabular-nums ${changeClass(day)}`}>
                {rupees(day, true)}
                {pct(day, value - day)}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-zinc-400">Total returns</dt>
              <dd className={`tabular-nums ${changeClass(total)}`}>
                {rupees(total, true)}
                {pct(total, invested)}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-zinc-400">Invested</dt>
              <dd className="tabular-nums">{rupees(invested)}</dd>
            </div>
          </dl>
        </>
      )}
    </section>
  );
}

export function WatchlistCard() {
  const lists = useQuery({ queryKey: ["watchlists"], queryFn: endpoints.watchlists, staleTime: 30_000 });
  const first = lists.data?.[0];
  const symbols = (first?.symbols ?? []).slice(0, 8);
  const quotes = useQuotes(symbols, 5000, symbols.length > 0);
  const by = new Map<string, Quote>((quotes.data?.quotes ?? []).map((q) => [q.symbol, q]));
  return (
    <section aria-label="Watchlist" className="rounded-2xl border border-zinc-800 bg-zinc-950/60">
      <div className="flex items-center justify-between px-5 pt-5">
        <h2 className="truncate text-lg font-semibold">{first?.name ?? "Watchlist"}</h2>
        <Link href="/watchlist" className="text-sm text-sky-300 hover:underline">
          See all
        </Link>
      </div>
      {lists.isLoading && <Skeleton className="m-5 h-40" />}
      {!lists.isLoading && symbols.length === 0 && <p className="px-5 py-4 text-sm text-zinc-500">Add stocks to a watchlist to see them here.</p>}
      <ul className="mt-2 divide-y divide-zinc-800/80">
        {symbols.map((s) => {
          const q = by.get(s);
          return (
            <li key={s}>
              <Link href={`/stock/${encodeURIComponent(s)}`} className="flex items-center gap-3 px-5 py-3 hover:bg-zinc-900/60">
                <Logo symbol={s} />
                <span className="min-w-0 flex-1 truncate font-medium">{s}</span>
                <span className="text-right tabular-nums">
                  <span className="block text-sm">{q ? `₹${money(q.ltp)}` : "—"}</span>
                  <span className={`block text-xs ${q ? changeClass(q.change_pct) : ""}`}>{q ? pctText(q.change_pct) : ""}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
