"use client";

import { useQuery } from "@tanstack/react-query";
import { motion, type Variants } from "motion/react";
import Link from "next/link";
import { useEffect, useMemo, useRef } from "react";

import { endpoints, hrefFor, type Quote } from "@/lib/api";
import { formatDuration, greeting } from "@/lib/market";
import { MODE } from "@/lib/relay/packet";
import { useMarketClock } from "@/hooks/use-market-clock";
import { unlessStreaming, useLiveWindow, useTicked } from "@/hooks/live";
import { Change, changeClass, LivePrice, Skeleton } from "@/components/common/price";
import { Heatmap } from "@/components/markets/heatmap";
import { Card } from "@/components/auth/require-login";
import { Investments, RecentlyViewed, Tools, TopMovers, WatchlistCard } from "@/components/markets/home-sections";
import { LivePatternsCard } from "@/components/patterns/live-patterns";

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
  const streaming = useRef(false);
  const { data, error, isLoading } = useQuery({
    queryKey: ["overview"],
    // with live ticks the tiles and colours move by themselves; tile sizes (index weights) refresh each minute
    queryFn: (ctx) => unlessStreaming(streaming.current, ctx, endpoints.overview, 60_000),
    refetchInterval: live ? 5000 : false,
  });
  const ticked = useTicked(data?.indices, live);
  const heat = useTicked(data?.heatmap, live, MODE.ltp);
  useEffect(() => {
    streaming.current = ticked.streaming && heat.streaming;
  }, [ticked.streaming, heat.streaming]);

  const indices = useMemo(() => ticked.rows ?? [], [ticked.rows]);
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
            {isLoading ? <Skeleton className="h-[420px]" /> : <Heatmap cells={heat.rows ?? []} />}
            {data?.weights_as_of && (
              <p className="mt-2 text-[10px] text-zinc-600">
                Tile size = free-float index weight (as of {data.weights_as_of}
                {data.heatmap.some((c) => c.approx) ? "; some approximate" : ""}), adjusted for price moves since then.
              </p>
            )}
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

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <div className="min-w-0 space-y-8 lg:col-span-2">
          <motion.div variants={rise}>
            <RecentlyViewed />
          </motion.div>
          <motion.div variants={rise}>
            <TopMovers />
          </motion.div>
          <motion.div variants={rise}>
            <LivePatternsCard />
          </motion.div>
          <motion.div variants={rise}>
            <Tools />
          </motion.div>
        </div>
        <div className="space-y-5">
          <motion.div variants={rise}>
            <Investments />
          </motion.div>
          <motion.div variants={rise}>
            <WatchlistCard />
          </motion.div>
        </div>
      </div>
    </motion.div>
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
