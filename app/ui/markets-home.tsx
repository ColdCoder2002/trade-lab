"use client";

import { useQuery } from "@tanstack/react-query";
import { motion, type Variants } from "motion/react";
import Link from "next/link";
import { useMemo } from "react";

import { money } from "../format";
import { endpoints, hrefFor, type Quote } from "../lib/api";
import { formatDuration, greeting } from "../lib/market";
import { useMarketClock } from "../use-market-clock";
import { useLiveWindow } from "./live";
import { Change, changeClass, LivePrice, Skeleton } from "./price";
import { Card } from "./require-login";

const SECTORS = new Set([
  "BANKNIFTY",
  "NIFTYIT",
  "FINNIFTY",
  "NIFTYPVTBANK",
  "NIFTYPSUBANK",
  "NIFTYAUTO",
  "NIFTYPHARMA",
  "NIFTYFMCG",
  "NIFTYMETAL",
  "NIFTYENERGY",
  "NIFTYREALTY",
  "NIFTYINFRA",
  "NIFTYMEDIA",
  "NIFTYCONSUMPTION",
]);
const HEADLINE = ["NIFTY50", "BANKNIFTY", "FINNIFTY", "NIFTYNXT50", "NIFTYMID100", "NIFTY500", "INDIAVIX"];

const rise: Variants = {
  hidden: { opacity: 0, y: 14 },
  show: { opacity: 1, y: 0, transition: { duration: 0.4, ease: "easeOut" } },
};

export function MarketsHome({ name }: { name: string }) {
  const live = useLiveWindow();
  const clock = useMarketClock();
  const { data, error, isLoading } = useQuery({
    queryKey: ["overview"],
    queryFn: endpoints.overview,
    refetchInterval: live ? 5000 : false,
  });

  const indices = useMemo(() => data?.indices ?? [], [data]);
  const headline = HEADLINE.map((s) => indices.find((i) => i.symbol === s)).filter((q): q is Quote => !!q);
  const sectors = indices
    .filter((i) => SECTORS.has(i.symbol))
    .sort((a, b) => Number(b.change_pct) - Number(a.change_pct));

  return (
    <motion.div initial="hidden" animate="show" variants={{ show: { transition: { staggerChildren: 0.06 } } }} className="w-full">
      <motion.div variants={rise} className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-zinc-500">{greeting()},</p>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            <span className="bg-gradient-to-r from-emerald-400 to-sky-400 bg-clip-text text-transparent">{name}</span>
          </h1>
        </div>
        {clock && (
          <p className="text-sm text-zinc-500">
            Market {clock.open ? <span className="text-emerald-400">open</span> : "closed"} ·{" "}
            {clock.open ? "closes" : "opens"} in {formatDuration(clock.minutesLeft)}
          </p>
        )}
      </motion.div>

      {error && (
        <motion.p variants={rise} className="mt-6 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-300">
          {(error as Error).message}
        </motion.p>
      )}

      <motion.div variants={rise} className="-mx-4 mt-6 flex gap-3 overflow-x-auto px-4 pb-2">
        {isLoading && Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-24 w-44 shrink-0" />)}
        {headline.map((q) => (
          <Link
            key={q.symbol}
            href={hrefFor(q)}
            className="w-44 shrink-0 rounded-2xl border border-zinc-800 bg-zinc-950/60 p-4 transition-all hover:-translate-y-0.5 hover:border-zinc-600"
          >
            <p className="truncate text-xs text-zinc-500">{q.name}</p>
            <p className="mt-1 text-lg font-semibold">
              <LivePrice value={q.ltp} />
            </p>
            <Change change={q.change} pct={q.change_pct} className="text-xs" />
          </Link>
        ))}
      </motion.div>

      <div className="mt-6 grid gap-5 lg:grid-cols-3">
        <motion.div variants={rise} className="lg:col-span-2">
          <Card>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-semibold">Nifty 50 heatmap</h2>
              <Link href="/index/NIFTY50" className="text-xs text-emerald-400 hover:underline">
                All stocks →
              </Link>
            </div>
            <Heatmap cells={data?.heatmap ?? []} loading={isLoading} />
          </Card>
        </motion.div>
        <motion.div variants={rise}>
          <Card className="h-full">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-semibold">Sectors today</h2>
              <Link href="/sectors" className="text-xs text-emerald-400 hover:underline">
                View all →
              </Link>
            </div>
            <SectorBars sectors={sectors} loading={isLoading} />
          </Card>
        </motion.div>
      </div>

      <div className="mt-5 grid gap-5 md:grid-cols-2">
        <motion.div variants={rise}>
          <Movers title="Top gainers" items={data?.gainers ?? []} loading={isLoading} />
        </motion.div>
        <motion.div variants={rise}>
          <Movers title="Top losers" items={data?.losers ?? []} loading={isLoading} />
        </motion.div>
      </div>
    </motion.div>
  );
}

function Movers({ title, items, loading }: { title: string; items: Quote[]; loading: boolean }) {
  return (
    <Card>
      <h2 className="mb-2 font-semibold">
        {title} <span className="text-xs font-normal text-zinc-500">Nifty 50</span>
      </h2>
      {loading && Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="my-2 h-9" />)}
      {!loading && items.length === 0 && <p className="py-4 text-sm text-zinc-500">Nothing here right now.</p>}
      <ul className="divide-y divide-zinc-900">
        {items.map((q) => (
          <li key={q.symbol}>
            <Link href={hrefFor(q)} className="flex items-center gap-3 py-2.5 transition-colors hover:bg-zinc-900/50">
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{q.symbol}</span>
                <span className="block truncate text-xs text-zinc-500">{q.name}</span>
              </span>
              <span className="text-right">
                <span className="block text-sm tabular-nums">₹{money(q.ltp)}</span>
                <span className={`block text-xs tabular-nums ${changeClass(q.change_pct)}`}>
                  {Number(q.change_pct) >= 0 ? "+" : ""}
                  {Number(q.change_pct).toFixed(2)}%
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function SectorBars({ sectors, loading }: { sectors: Quote[]; loading: boolean }) {
  const max = Math.max(1, ...sectors.map((s) => Math.abs(Number(s.change_pct))));
  if (loading) return <Skeleton className="h-64" />;
  return (
    <ul className="space-y-2">
      {sectors.map((s) => {
        const pct = Number(s.change_pct);
        const w = (Math.abs(pct) / max) * 50;
        return (
          <li key={s.symbol}>
            <Link href={`/index/${s.symbol}`} className="group grid grid-cols-[96px_1fr_52px] items-center gap-2 text-xs">
              <span className="truncate text-zinc-400 group-hover:text-white">{s.name.replace("Nifty ", "")}</span>
              <span className="relative h-2 rounded-full bg-zinc-900">
                <span className="absolute inset-y-0 left-1/2 w-px bg-zinc-700" />
                <motion.span
                  className={`absolute inset-y-0 rounded-full ${pct >= 0 ? "bg-emerald-500/80" : "bg-red-500/80"}`}
                  style={pct >= 0 ? { left: "50%" } : { right: "50%" }}
                  initial={{ width: 0 }}
                  animate={{ width: `${w}%` }}
                  transition={{ duration: 0.6, ease: "easeOut" }}
                />
              </span>
              <span className={`text-right tabular-nums ${changeClass(pct)}`}>
                {pct >= 0 ? "+" : ""}
                {pct.toFixed(2)}%
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function heatColor(pct: number): string {
  const a = Math.min(1, Math.abs(pct) / 3) * 0.75 + 0.15;
  return pct >= 0 ? `rgba(22,163,74,${a})` : `rgba(220,38,38,${a})`;
}

function Heatmap({
  cells,
  loading,
}: {
  cells: { symbol: string; industry: string; change_pct: string }[];
  loading: boolean;
}) {
  const groups = useMemo(() => {
    const m = new Map<string, typeof cells>();
    for (const c of cells) {
      const k = c.industry || "Other";
      m.set(k, [...(m.get(k) ?? []), c]);
    }
    return [...m.entries()].sort((a, b) => b[1].length - a[1].length);
  }, [cells]);
  if (loading) return <Skeleton className="h-64" />;
  return (
    <div className="flex flex-wrap gap-1.5">
      {groups.map(([industry, list]) => (
        <div key={industry} className="flex-grow" style={{ flexBasis: `${Math.max(list.length * 64, 120)}px` }}>
          <p className="mb-1 truncate text-[10px] uppercase tracking-wide text-zinc-500">{industry}</p>
          <div className="flex flex-wrap gap-1">
            {list.map((c) => {
              const pct = Number(c.change_pct);
              return (
                <Link
                  key={c.symbol}
                  href={`/stock/${c.symbol}`}
                  title={`${c.symbol} ${pct.toFixed(2)}%`}
                  className="min-w-[60px] flex-1 rounded-md px-1.5 py-2 text-center transition-transform hover:scale-105"
                  style={{ background: heatColor(pct) }}
                >
                  <span className="block truncate text-[11px] font-medium text-white">{c.symbol}</span>
                  <span className="block text-[10px] tabular-nums text-white/80">
                    {pct >= 0 ? "+" : ""}
                    {pct.toFixed(2)}%
                  </span>
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
