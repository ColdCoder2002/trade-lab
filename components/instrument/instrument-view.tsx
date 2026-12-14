"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { money } from "@/lib/format";
import { endpoints, type Instrument, type Kind } from "@/lib/api";
import { Heatmap } from "@/components/markets/heatmap";
import { unlessStreaming, useLiveWindow, useQuotes, useStreamWindow, useTicked } from "@/hooks/live";
import { MODE } from "@/lib/relay/packet";
import { WatchButton } from "@/components/watchlist/watch-button";
import { TradeButtons } from "@/components/paper/ticket-provider";
import { Change, changeClass, LivePrice, Skeleton } from "@/components/common/price";
import { ProChart } from "@/components/chart/pro-chart";
import { Card, Page, RequireLogin } from "@/components/auth/require-login";
import { SimpleChart } from "@/components/instrument/simple-chart";

const INDEX_NAMES: Record<string, string> = {
  NIFTY50: "Nifty 50",
  NIFTYNXT50: "Nifty Next 50",
  NIFTYMID100: "Midcap 100",
  NIFTY500: "Nifty 500",
  BANKNIFTY: "Bank",
  FINNIFTY: "Fin Services",
  NIFTYIT: "IT",
  NIFTYPVTBANK: "Pvt Bank",
  NIFTYPSUBANK: "PSU Bank",
  NIFTYAUTO: "Auto",
  NIFTYPHARMA: "Pharma",
  NIFTYFMCG: "FMCG",
  NIFTYMETAL: "Metal",
  NIFTYENERGY: "Energy",
  NIFTYREALTY: "Realty",
  NIFTYINFRA: "Infra",
  NIFTYMEDIA: "Media",
  NIFTYCONSUMPTION: "Consumption",
};

export function InstrumentPage({ symbol, kind }: { symbol: string; kind: Kind }) {
  return (
    <RequireLogin>
      <InstrumentView symbol={symbol.toUpperCase()} kind={kind} />
    </RequireLogin>
  );
}

function Stat({ label, value }: { label: string; value?: string }) {
  return (
    <div>
      <p className="text-xs text-zinc-500">{label}</p>
      <p className="mt-0.5 font-medium tabular-nums">{value ? money(value) : "—"}</p>
    </div>
  );
}

function InstrumentView({ symbol, kind }: { symbol: string; kind: Kind }) {
  const qc = useQueryClient();
  const detail = useQuery({ queryKey: ["instrument", symbol], queryFn: () => endpoints.instrument(symbol) });
  const quotes = useQuotes([symbol], 3000, detail.isSuccess);
  const q = quotes.data?.quotes[0];
  const yearly = useQuery({
    queryKey: ["candles", symbol, "1d", "1y"],
    queryFn: () => endpoints.candles(symbol, "1d", "1y"),
    enabled: detail.isSuccess,
  });
  // "?chart=pro" (e.g. from the Signal Board) opens the advanced chart straight away
  const [pro, setPro] = useState(() => typeof window !== "undefined" && new URLSearchParams(window.location.search).get("chart") === "pro");
  const closePro = useCallback(() => setPro(false), []);

  // Remember this symbol for the ticker tape.
  useEffect(() => {
    if (!detail.isSuccess) return;
    endpoints
      .addRecent(symbol)
      .then((list) => qc.setQueryData(["recent"], list))
      .catch(() => {});
  }, [detail.isSuccess, symbol, qc]);

  const week52 = useMemo(() => {
    const c = yearly.data?.candles ?? [];
    if (!c.length) return null;
    return {
      high: String(Math.max(...c.map((x) => Number(x.h)))),
      low: String(Math.min(...c.map((x) => Number(x.l)))),
    };
  }, [yearly.data]);

  if (detail.error) {
    return (
      <Page>
        <p className="mt-16 text-center text-zinc-400">{(detail.error as Error).message}</p>
      </Page>
    );
  }
  const d = detail.data;

  return (
    <Page>
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="grid gap-5 lg:grid-cols-[1fr_320px]">
        <Card className="min-w-0">
          <div className="flex items-start gap-3">
            <span
              className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl text-sm font-bold ${
                kind === "INDEX" ? "bg-sky-500/15 text-sky-300" : "bg-emerald-500/15 text-emerald-300"
              }`}
            >
              {symbol.slice(0, 2)}
            </span>
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-lg font-semibold sm:text-xl">{d?.name || symbol}</h1>
              <p className="text-xs text-zinc-500">
                {kind === "INDEX" ? "NSE index" : `NSE: ${symbol}`}
                {d?.industry && ` · ${d.industry}`}
              </p>
            </div>
            {kind === "EQ" && (
              <Link
                href={`/backtest?symbol=${encodeURIComponent(symbol)}`}
                className="shrink-0 rounded-lg border border-zinc-700 px-3 py-1.5 text-sm font-medium text-zinc-200 hover:bg-zinc-900"
              >
                Backtest it
              </Link>
            )}
            {kind === "EQ" && (
              <Link
                href={`/backtest/patterns?symbol=${encodeURIComponent(symbol)}`}
                className="hidden shrink-0 rounded-lg border border-violet-500/40 px-3 py-1.5 text-sm font-medium text-violet-200 hover:bg-violet-500/10 sm:block"
              >
                Patterns
              </Link>
            )}
            {kind === "EQ" && (
              <span className="hidden shrink-0 sm:block">
                <TradeButtons symbol={symbol} name={d?.name} />
              </span>
            )}
            <WatchButton symbol={symbol} />
          </div>
          <div className="mt-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            {q ? (
              <>
                <span className="text-3xl font-semibold">
                  {kind === "EQ" && "₹"}
                  <LivePrice value={q.ltp} />
                </span>
                <Change change={q.change} pct={q.change_pct} className="text-sm" />
                <span className="text-xs text-zinc-500">1D</span>
              </>
            ) : quotes.error ? (
              <span className="text-sm text-amber-400">Live price unavailable: {(quotes.error as Error).message}</span>
            ) : (
              <Skeleton className="h-9 w-48" />
            )}
          </div>
          <div className="mt-4">
            <SimpleChart symbol={symbol} prevClose={q?.prev_close} onExpand={() => setPro(true)} />
          </div>
        </Card>

        <div className="flex flex-col gap-5">
          <Card>
            <p className="mb-3 text-xs uppercase tracking-wide text-zinc-500">Today</p>
            <div className="grid grid-cols-2 gap-4">
              <Stat label="Open" value={q?.open} />
              <Stat label="Prev close" value={q?.prev_close} />
              <Stat label="Day high" value={q?.high} />
              <Stat label="Day low" value={q?.low} />
              <Stat label="52W high" value={week52?.high} />
              <Stat label="52W low" value={week52?.low} />
            </div>
            {q && week52 && (
              <RangeBar low={Number(week52.low)} high={Number(week52.high)} value={Number(q.ltp)} />
            )}
          </Card>
          {d && d.indices.length > 0 && (
            <Card>
              <p className="mb-3 text-xs uppercase tracking-wide text-zinc-500">Part of</p>
              <div className="flex flex-wrap gap-2">
                {d.indices.map((i) => (
                  <Link
                    key={i}
                    href={`/index/${i}`}
                    className="rounded-full border border-zinc-700 px-3 py-1 text-xs text-zinc-300 transition-colors hover:border-sky-500/60 hover:text-sky-300"
                  >
                    {INDEX_NAMES[i] ?? i}
                  </Link>
                ))}
              </div>
            </Card>
          )}
        </div>
      </motion.div>

      {kind === "INDEX" && <Constituents index={symbol} />}

      <AnimatePresence>
        {pro && (
          <ProChart
            symbol={symbol}
            name={d?.name ?? symbol}
            kind={kind}
            ltp={q?.ltp}
            change={q?.change}
            pct={q?.change_pct}
            day={q && { open: q.open, high: q.high, low: q.low }}
            onClose={closePro}
          />
        )}
      </AnimatePresence>
      {kind === "EQ" && (
        <>
          <div className="h-16 sm:hidden" />
          <div className="fixed inset-x-0 bottom-[calc(3.6rem+env(safe-area-inset-bottom))] z-40 border-t border-zinc-800 bg-zinc-950/90 px-4 py-2 backdrop-blur-xl sm:hidden">
            <TradeButtons symbol={symbol} name={d?.name} size="lg" />
          </div>
        </>
      )}
    </Page>
  );
}

function RangeBar({ low, high, value }: { low: number; high: number; value: number }) {
  const pos = high > low ? Math.min(100, Math.max(0, ((value - low) / (high - low)) * 100)) : 50;
  return (
    <div className="mt-4">
      <div className="relative h-1.5 rounded-full bg-gradient-to-r from-red-500/60 via-zinc-600 to-emerald-500/60">
        <motion.span
          className="absolute -top-1 h-3.5 w-1 rounded bg-white"
          initial={{ left: "50%" }}
          animate={{ left: `${pos}%` }}
          transition={{ type: "spring", stiffness: 120, damping: 20 }}
        />
      </div>
      <p className="mt-1 text-center text-[10px] text-zinc-500">52-week range</p>
    </div>
  );
}

const PAGE = 50;

/** Index members with live prices (50 per page = one Angel call). */
export function Constituents({ index }: { index: string }) {
  const members = useQuery({ queryKey: ["members", index], queryFn: () => endpoints.members(index) });
  const [industry, setIndustry] = useState<string>("All");
  const [page, setPage] = useState(0);
  const [sort, setSort] = useState<"symbol" | "gain" | "loss">("symbol");
  const [view, setView] = useState<"list" | "heatmap">("list");
  const live = useLiveWindow();
  const stream = useStreamWindow();
  const canHeat = (members.data?.length ?? 0) > 0 && (members.data?.length ?? 0) <= 100;
  const heatStreaming = useRef(false);
  const heat = useQuery({
    queryKey: ["heatmap", index],
    // with live ticks the colours move by themselves; tile sizes (weights) refresh each minute
    queryFn: (ctx) => unlessStreaming(heatStreaming.current, ctx, () => endpoints.heatmap(index), 60_000),
    enabled: canHeat && view === "heatmap",
    refetchInterval: live ? 5000 : false,
  });
  const heatLive = useTicked(heat.data?.cells, stream && view === "heatmap", MODE.ltp);
  useEffect(() => {
    heatStreaming.current = heatLive.streaming;
  }, [heatLive.streaming]);

  const all = useMemo(() => members.data ?? [], [members.data]);
  const industries = useMemo(
    () => ["All", ...Array.from(new Set(all.map((m) => m.industry).filter(Boolean))).sort()],
    [all],
  );
  const filtered = industry === "All" ? all : all.filter((m) => m.industry === industry);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const slice: Instrument[] = filtered.slice(page * PAGE, page * PAGE + PAGE);
  const quotes = useQuotes(
    slice.map((m) => m.symbol),
    5000,
    slice.length > 0,
  );
  const bySym = new Map((quotes.data?.quotes ?? []).map((q) => [q.symbol, q]));
  const rows = [...slice].sort((a, b) => {
    if (sort === "symbol") return a.symbol.localeCompare(b.symbol);
    const pa = Number(bySym.get(a.symbol)?.change_pct ?? 0);
    const pb = Number(bySym.get(b.symbol)?.change_pct ?? 0);
    return sort === "gain" ? pb - pa : pa - pb;
  });

  if (members.isSuccess && all.length === 0) return null;
  return (
    <Card className="mt-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">
          Constituents <span className="text-sm font-normal text-zinc-500">({filtered.length})</span>
        </h2>
        <div className="flex flex-wrap gap-1 text-xs">
          {canHeat &&
            (["list", "heatmap"] as const).map((v) => (
              <button
                key={v}
                onClick={() => setView(v)}
                aria-pressed={view === v}
                className={`rounded-md px-2.5 py-1 capitalize ${view === v ? "bg-emerald-500/15 text-emerald-300" : "text-zinc-500 hover:text-zinc-200"}`}
              >
                {v}
              </button>
            ))}
          {canHeat && <span className="mx-1 w-px bg-zinc-800" />}
          {view === "list" && (["symbol", "gain", "loss"] as const).map((s) => (
            <button
              key={s}
              onClick={() => setSort(s)}
              aria-pressed={sort === s}
              className={`rounded-md px-2.5 py-1 ${sort === s ? "bg-zinc-800 text-white" : "text-zinc-500 hover:text-zinc-200"}`}
            >
              {s === "symbol" ? "A-Z" : s === "gain" ? "Top gainers" : "Top losers"}
            </button>
          ))}
        </div>
      </div>
      {view === "heatmap" && (
        <div className="mt-4">
          {heat.isLoading && <Skeleton className="h-[420px]" />}
          {heat.error && <p className="text-sm text-red-400">{(heat.error as Error).message}</p>}
          {heat.data && <Heatmap cells={heatLive.rows ?? heat.data.cells} grouped={index === "NIFTY50" || index === "NIFTYNXT50" || index === "NIFTYMID100"} />}
          {heat.data && (
            <p className="mt-2 text-[10px] text-zinc-600">
              Tile size = index weight (
              {heat.data.weights_as_of
                ? `free-float, as of ${heat.data.weights_as_of}${heat.data.cells.some((c) => c.approx) ? ", some approximate" : ""}`
                : heat.data.weights_source}
              ).
            </p>
          )}
        </div>
      )}
      {view === "list" && (
      <>
      {industries.length > 2 && (
        <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
          {industries.map((i) => (
            <button
              key={i}
              onClick={() => {
                setIndustry(i);
                setPage(0);
              }}
              className={`shrink-0 rounded-full border px-3 py-1 text-xs ${
                industry === i ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-300" : "border-zinc-800 text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {i}
            </button>
          ))}
        </div>
      )}
      <div className="mt-3 divide-y divide-zinc-900">
        {members.isLoading &&
          Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="my-2 h-10" />)}
        {rows.map((m) => {
          const q = bySym.get(m.symbol);
          return (
            <Link
              key={m.symbol}
              href={`/stock/${m.symbol}`}
              className="flex items-center gap-3 px-1 py-2.5 transition-colors hover:bg-zinc-900/60"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{m.symbol}</span>
                <span className="block truncate text-xs text-zinc-500">{m.name}</span>
              </span>
              <span className="text-right">
                <span className="block text-sm tabular-nums">{q ? money(q.ltp) : "—"}</span>
                <span className={`block text-xs tabular-nums ${q ? changeClass(q.change_pct) : "text-zinc-600"}`}>
                  {q ? `${Number(q.change_pct) >= 0 ? "+" : ""}${Number(q.change_pct).toFixed(2)}%` : ""}
                </span>
              </span>
            </Link>
          );
        })}
      </div>
      {pages > 1 && view === "list" && (
        <div className="mt-3 flex items-center justify-center gap-2 text-sm">
          <button disabled={page === 0} onClick={() => setPage((p) => p - 1)} className="rounded-md px-3 py-1 text-zinc-400 hover:text-white disabled:opacity-30">
            ← Prev
          </button>
          <span className="text-zinc-500">
            {page + 1} / {pages}
          </span>
          <button disabled={page >= pages - 1} onClick={() => setPage((p) => p + 1)} className="rounded-md px-3 py-1 text-zinc-400 hover:text-white disabled:opacity-30">
            Next →
          </button>
        </div>
      )}
      </>
      )}
    </Card>
  );
}
