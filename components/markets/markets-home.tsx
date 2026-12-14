"use client";

import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import { Box, IndexChips, IndexStrip, Investments, SectorBars, TopMovers, TopPatterns, WatchlistCard, rise } from "@/components/markets/home-sections";
import { Breadth, BreadthPanel, BreadthSheet, DayChange, DayEvents, HeroNumber, NiftyLine, Note } from "@/components/markets/home-pulse";
import { useDesktop } from "@/hooks/use-desktop";
import { useMarketClock } from "@/hooks/use-market-clock";
import { unlessStreaming, useLiveWindow, useStreamWindow, useTicked } from "@/hooks/live";
import { endpoints, type Quote } from "@/lib/api";
import { SECTORS } from "@/lib/market";
import { MODE } from "@/lib/relay/packet";
import { dayEvents, heroNote, sectorNote } from "@/lib/story";

const STRIP = ["BANKNIFTY", "FINNIFTY", "NIFTYNXT50", "NIFTYMID100", "NIFTY500", "INDIAVIX"];

/** "Live", or the weekday of the last session's close ("Friday close"). */
function sessionLabel(open: boolean | undefined, lastBar: number | undefined): string {
  if (open) return "Live";
  if (!lastBar) return "";
  return `${new Date(lastBar * 1000).toLocaleDateString("en-IN", { weekday: "long", timeZone: "Asia/Kolkata" })} close`;
}

export function MarketsHome() {
  const live = useLiveWindow();
  const stream = useStreamWindow();
  const clock = useMarketClock();
  const desktop = useDesktop();
  const streaming = useRef(false);
  const [breadthOpen, setBreadthOpen] = useState(false);
  const { data, error, isLoading } = useQuery({
    queryKey: ["overview"],
    // with live ticks the numbers move by themselves; the list refreshes each minute
    queryFn: (ctx) => unlessStreaming(streaming.current, ctx, endpoints.overview, 60_000),
    refetchInterval: live ? 5000 : false,
  });
  const line = useQuery({
    queryKey: ["candles", "NIFTY50", "5m", "1d"],
    queryFn: () => endpoints.candles("NIFTY50", "5m", "1d"),
    refetchInterval: live ? 60_000 : false,
    staleTime: 60_000,
  });
  const candles = useMemo(() => line.data?.candles ?? [], [line.data]);
  const ticked = useTicked(data?.indices, stream);
  const heat = useTicked(data?.heatmap, stream, MODE.ltp);
  useEffect(() => {
    streaming.current = ticked.streaming && heat.streaming;
  }, [ticked.streaming, heat.streaming]);
  const indices = useMemo(() => ticked.rows ?? [], [ticked.rows]);
  const nifty = indices.find((i) => i.symbol === "NIFTY50");
  const strip = STRIP.map((s) => indices.find((i) => i.symbol === s)).filter((q): q is Quote => !!q);
  const sectors = indices.filter((i) => SECTORS.has(i.symbol)).sort((a, b) => Number(b.change_pct) - Number(a.change_pct));
  const cells = heat.rows ?? [];
  const prev = Number(nifty?.prev_close ?? 0);
  // the story belongs to the session on the chart: yesterday's before 9:15, today's after
  const day = candles.length ? new Date(candles.at(-1)!.t * 1000).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) : "";
  const events = useMemo(() => dayEvents(candles, prev, live), [candles, prev, live]);
  const hero = heroNote(cells, nifty, candles, day);
  const posts = useQuery({ queryKey: ["posts"], queryFn: () => endpoints.posts(), enabled: !desktop, staleTime: 60_000 });

  const allSectors = (
    <Link href="/sectors" className="tap border-b border-ink-bar text-xs text-ink-muted hover:text-ink-text">
      All sectors
    </Link>
  );

  return (
    <motion.div initial="hidden" animate="show" variants={{ show: { transition: { staggerChildren: 0.06 } } }} className="ink-page mx-auto w-full max-w-[1440px] px-4 pb-10 pt-5 font-plex text-ink-text md:px-10 md:pt-7">
      {error && (
        <p className="mb-4 rounded-md border border-ink-warn/40 bg-ink-warn/10 p-3 text-sm text-ink-warn">{(error as Error).message}</p>
      )}

      <motion.div variants={rise}>
        <h1 className="text-xs text-ink-muted md:text-[13px]">
          Nifty 50 <span className="text-ink-faint">· {sessionLabel(clock?.open, candles.at(-1)?.t)}</span>
        </h1>
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <span className="text-[40px] font-semibold leading-[1.1] tracking-[-0.03em] md:text-[68px]">
            {nifty ? <HeroNumber value={nifty.ltp} /> : <span className="inline-block h-14 w-64 animate-pulse rounded bg-ink-soft align-middle" />}
          </span>
          {nifty && <DayChange q={nifty} className="text-sm md:text-xl" />}
          <Note text={hero} size={desktop ? 26 : 20} />
        </div>
      </motion.div>

      <motion.div variants={rise} className="mt-3.5">
        {nifty && <NiftyLine candles={candles} prev={prev} ltp={nifty.ltp} live={live} height={desktop ? 260 : 160} events={events} />}
        <div className="mt-2.5">
          <DayEvents events={events} desktop={desktop} />
        </div>
      </motion.div>
      <motion.div variants={rise} className="mt-3">
        <Breadth cells={cells} open={breadthOpen} onOpen={() => setBreadthOpen((o) => (desktop ? !o : true))} />
      </motion.div>
      <AnimatePresence>{desktop && breadthOpen && <BreadthPanel cells={cells} />}</AnimatePresence>

      {desktop ? (
        <>
          <div className="mt-5">
            <IndexStrip list={strip} />
          </div>
          <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_1.25fr_1fr]">
            <Box title="Sectors" link={allSectors}>
              <SectorBars sectors={sectors} loading={isLoading} />
              <Note text={sectorNote(sectors)} size={20} tilt={-1.5} className="mt-3" />
            </Box>
            <div className="grid content-start gap-5">
              <TopMovers />
              <TopPatterns />
            </div>
            <div className="grid content-start gap-5 md:col-span-2 lg:col-span-1">
              <Investments />
              <WatchlistCard />
            </div>
          </div>
        </>
      ) : (
        <div className="space-y-5">
          <IndexChips list={strip} />
          <TopMovers />
          <TopPatterns rows={4} />
          <Box title="Sectors" link={allSectors}>
            <SectorBars sectors={sectors.slice(0, 6)} loading={isLoading} />
            <Note text={sectorNote(sectors)} size={18} tilt={-1.5} className="mt-3" />
          </Box>
          <Link href="/daily" className="flex items-center justify-between gap-3 border-t border-ink-line pt-4 text-sm">
            <span className="min-w-0">
              <span className="block font-paper text-lg">The TradeLab Daily</span>
              <span className="block truncate text-xs text-ink-muted">
                {posts.data?.[0] ? `${posts.data[0].title} · ${posts.data.length} ${posts.data.length === 1 ? "post" : "posts"}` : "No posts yet"}
              </span>
            </span>
            <span aria-hidden className="text-ink-muted">→</span>
          </Link>
          <BreadthSheet cells={cells} open={breadthOpen} onClose={() => setBreadthOpen(false)} />
        </div>
      )}
    </motion.div>
  );
}
