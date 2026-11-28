"use client";

/** Candlestick patterns across the Nifty 500, one row per stock with its patterns of the last
 * sessions (lib/patterns/group.ts). `LivePatternsCard` is the home preview; `LivePatternsPage`
 * lists the stocks on the left and every pattern on the right to filter by. A row opens the
 * stock in the Pattern Lab; a pattern name opens it with that pattern. */

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";

import { Page, RequireLogin } from "@/components/auth/require-login";
import { Skeleton } from "@/components/common/price";
import { PatternGlyph } from "@/components/patterns/pattern-glyph";
import { useLiveWindow } from "@/hooks/live";
import { endpoints } from "@/lib/api";
import { dateLine, groupLive, readUniverse, stateBadge, stocksPerPattern, UNIVERSE_KEY, UNIVERSES, type Side, type StockGroup, type Universe } from "@/lib/patterns/group";
import type { PatternInfo } from "@/lib/patterns/types";
import { SIDE_COLOR, SIDE_LABEL, type StateFilter } from "@/lib/patterns/view";

const STATE_VALUES: StateFilter[] = ["all", "forming", "confirmed"];
const SIDE_VALUES: Side[] = ["all", "bull", "bear"];

/** `/patterns` link that keeps the card's filters. */
export function patternsHref(state: StateFilter, side: Side, universe: Universe = "n500"): string {
  const q = new URLSearchParams();
  if (state !== "all") q.set("state", state);
  if (side !== "all") q.set("side", side);
  if (universe !== "n500") q.set("list", universe);
  const qs = q.toString();
  return qs ? `/patterns?${qs}` : "/patterns";
}

const day = (d: string) => new Date(`${d}T00:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
const lab = (symbol: string, pattern?: string) => `/backtest/patterns?symbol=${encodeURIComponent(symbol)}${pattern ? `&pattern=${pattern}` : ""}`;

function useLive() {
  const live = useLiveWindow();
  const cat = useQuery({ queryKey: ["patterns"], queryFn: endpoints.patterns, staleTime: Infinity });
  const rows = useQuery({ queryKey: ["patterns-live"], queryFn: endpoints.patternsLive, refetchInterval: live ? 60_000 : false, staleTime: 60_000 });
  const info = useMemo(() => new Map((cat.data ?? []).map((p) => [p.id, p])), [cat.data]);
  return { cat, rows, info };
}

function storedUniverse(): Universe {
  try {
    return readUniverse(window.localStorage.getItem(UNIVERSE_KEY));
  } catch {
    return "n500";
  }
}

function remember(u: Universe) {
  try {
    window.localStorage.setItem(UNIVERSE_KEY, u);
  } catch {
    // not remembered; the choice still applies now
  }
}

function Chips<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="flex shrink-0 gap-1.5" role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          onClick={() => onChange(v)}
          className={`whitespace-nowrap rounded-full border px-3.5 py-1.5 text-sm transition ${value === v ? "border-sky-500 bg-sky-600 text-white" : "border-zinc-700 text-zinc-300 hover:border-zinc-500"}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

function UniversePick({ value, onChange }: { value: Universe; onChange: (u: Universe) => void }) {
  return (
    <select
      aria-label="Stock list"
      value={value}
      onChange={(e) => onChange(readUniverse(e.target.value))}
      className="shrink-0 cursor-pointer rounded-full border border-zinc-700 bg-zinc-950 px-3.5 py-1.5 text-sm text-zinc-200 outline-none hover:border-zinc-500 focus:border-sky-500"
    >
      {UNIVERSES.map(([v, text]) => (
        <option key={v} value={v}>
          {text}
        </option>
      ))}
    </select>
  );
}

const STATES: [StateFilter, string][] = [
  ["all", "All"],
  ["forming", "Forming"],
  ["confirmed", "Confirmed"],
];
const SIDES: [Side, string][] = [
  ["all", "All"],
  ["bull", "Bullish"],
  ["bear", "Bearish"],
];

function Filters({ state, side, universe, setState, setSide, setUniverse }: { state: StateFilter; side: Side; universe: Universe; setState: (v: StateFilter) => void; setSide: (v: Side) => void; setUniverse: (v: Universe) => void }) {
  return (
    <div className="-mx-1 flex items-center gap-3 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      <Chips label="Pattern state" value={state} options={STATES} onChange={setState} />
      <span aria-hidden className="h-6 w-px shrink-0 bg-zinc-800" />
      <Chips label="Pattern side" value={side} options={SIDES} onChange={setSide} />
      <UniversePick value={universe} onChange={setUniverse} />
    </div>
  );
}

function StockRow({ g, info }: { g: StockGroup; info: Map<string, PatternInfo> }) {
  const first = info.get(g.rows[0].pattern);
  return (
    <li className="relative transition-colors hover:bg-zinc-900/60">
      <Link href={lab(g.symbol)} aria-label={`${g.symbol}: all patterns in the Pattern Lab`} className="absolute inset-0" />
      <div className="pointer-events-none relative flex items-start gap-4 px-4 py-3.5">
        <span className="grid h-12 w-14 shrink-0 place-items-center">{first && <PatternGlyph shape={first.shape} size={44} />}</span>
        <span className="min-w-0 flex-1 space-y-2">
          <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm">
            <span className="font-semibold">{g.symbol}</span>
            <span className="truncate text-zinc-400">{g.name}</span>
            {g.mixed && <span className="rounded-full border border-amber-500/50 px-2 py-0.5 text-[11px] font-semibold text-amber-300">Mixed</span>}
          </span>
          {g.rows.map((r) => (
            <span key={`${r.pattern}-${r.day}`} className="block space-y-0.5">
              <span className="flex flex-wrap items-center gap-2">
                <Link href={lab(g.symbol, r.pattern)} aria-label={`${g.symbol} ${r.pattern_name} in the Pattern Lab`} className="pointer-events-auto relative font-medium hover:underline">
                  {r.pattern_name}
                </Link>
                <span className="rounded-full px-2 py-0.5 text-xs font-medium" style={{ background: `${SIDE_COLOR[r.side]}22`, color: SIDE_COLOR[r.side] }}>
                  {SIDE_LABEL[r.side]}
                </span>
                <span className={`rounded-full border px-2 py-0.5 text-xs ${r.state === "forming" ? "border-amber-400/40 bg-amber-500/10 text-amber-300" : "border-zinc-700 text-zinc-300"}`}>{stateBadge(r)}</span>
              </span>
              <span className={`block text-xs ${r.state === "forming" ? "text-amber-300/90" : "text-zinc-500"}`}>{dateLine(r)}</span>
            </span>
          ))}
        </span>
      </div>
    </li>
  );
}

function WatchNote({ universe, outside }: { universe: Universe; outside?: number }) {
  if (universe !== "wl" || !outside) return null;
  return (
    <p className="border-b border-zinc-800 px-4 py-2 text-xs text-zinc-500">
      {outside} watchlist stock{outside === 1 ? " is" : "s are"} outside the Nifty 500 and not scanned.
    </p>
  );
}

/** Home page preview: the first stocks with the same filters, and a link to the full page. */
export function LivePatternsCard() {
  const { rows, info } = useLive();
  const [state, setState] = useState<StateFilter>("all");
  const [side, setSide] = useState<Side>("all");
  const [universe, setUniverse] = useState<Universe>(storedUniverse);
  const groups = groupLive(rows.data?.rows ?? [], state, side, universe);
  return (
    <section aria-label="Candlestick patterns">
      <div className="space-y-3">
        <div>
          <h2 className="text-xl font-semibold">Candlestick patterns</h2>
          <p className="text-sm text-zinc-500">Today&apos;s candle and the last 3 sessions</p>
        </div>
        <Filters
          state={state}
          side={side}
          universe={universe}
          setState={setState}
          setSide={setSide}
          setUniverse={(u) => {
            setUniverse(u);
            remember(u);
          }}
        />
      </div>
      <div className="mt-3 overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950/60">
        <WatchNote universe={universe} outside={rows.data?.watch_outside} />
        {rows.isLoading && <Skeleton className="m-4 h-40" />}
        {rows.error && <p className="p-4 text-sm text-amber-300">{(rows.error as Error).message}</p>}
        {!rows.isLoading && !rows.error && groups.length === 0 && <p className="p-6 text-center text-sm text-zinc-500">No patterns here right now.</p>}
        <ul className="divide-y divide-zinc-800/80" aria-label="Stocks">
          {groups.slice(0, 5).map((g) => (
            <StockRow key={g.symbol} g={g} info={info} />
          ))}
        </ul>
        <Link href={patternsHref(state, side, universe)} className="block border-t border-zinc-800 px-4 py-3 text-center text-sm font-medium text-sky-300 hover:bg-zinc-900/60">
          See all candlestick patterns{rows.data ? ` (${groups.length})` : ""} →
        </Link>
      </div>
    </section>
  );
}

export function LivePatternsPage() {
  return (
    <RequireLogin>
      <Suspense>
        <LivePatterns />
      </Suspense>
    </RequireLogin>
  );
}

function LivePatterns() {
  const { cat, rows, info } = useLive();
  const params = useSearchParams();
  const urlState = STATE_VALUES.find((v) => v === params.get("state")) ?? "all";
  const urlSide = SIDE_VALUES.find((v) => v === params.get("side")) ?? "all";
  const urlList = params.get("list");
  const urlUniverse = urlList ? readUniverse(urlList) : null;
  const [state, setState] = useState<StateFilter>(urlState);
  const [side, setSide] = useState<Side>(urlSide);
  const [universe, setUniverse] = useState<Universe>(() => urlUniverse ?? storedUniverse());
  const [pattern, setPattern] = useState<string | null>(null);
  // kept alive between visits (cacheComponents): a new "See all" link brings new filters
  const urlKey = `${urlState}|${urlSide}|${urlList ?? ""}`;
  const [seenUrl, setSeenUrl] = useState(urlKey);
  if (urlKey !== seenUrl) {
    setSeenUrl(urlKey);
    setState(urlState);
    setSide(urlSide);
    if (urlUniverse) setUniverse(urlUniverse);
    setPattern(null);
  }
  useEffect(() => {
    try {
      const want = patternsHref(state, side, universe);
      if (window.location.pathname + window.location.search !== want) window.history.replaceState(null, "", want);
    } catch {
      // URL not updated; the filters still work.
    }
  }, [state, side, universe]);

  const all = useMemo(() => rows.data?.rows ?? [], [rows.data]);
  const groups = groupLive(all, state, side, universe, pattern);
  const counts = useMemo(() => stocksPerPattern(groupLive(all, state, side, universe)), [all, state, side, universe]);
  const patterns = (cat.data ?? []).filter((p) => side === "all" || p.side === side).sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0) || a.name.localeCompare(b.name));
  const picked = pattern ? info.get(pattern) : undefined;

  return (
    <Page>
      <div className="space-y-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Candlestick patterns</h1>
          <p className="mt-1 text-sm text-zinc-500">
            {rows.data?.market_open ? "Today's candle is live (forming)" : "Market closed"}
            {rows.data?.days.length ? ` · sessions: ${rows.data.days.map(day).join(", ")}` : ""}
          </p>
        </div>
        <Filters
          state={state}
          side={side}
          universe={universe}
          setState={setState}
          setSide={setSide}
          setUniverse={(u) => {
            setUniverse(u);
            remember(u);
          }}
        />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <section aria-label="Stocks with patterns" className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950/60">
          <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-3">
            <p className="text-sm font-semibold">
              {picked ? `${picked.name}: ` : ""}
              {groups.length} stock{groups.length === 1 ? "" : "s"}
            </p>
            {picked && (
              <button type="button" onClick={() => setPattern(null)} className="rounded-full border border-zinc-700 px-3 py-1 text-xs text-zinc-300 hover:bg-zinc-800">
                All patterns
              </button>
            )}
          </div>
          <WatchNote universe={universe} outside={rows.data?.watch_outside} />
          {rows.isLoading && <Skeleton className="m-4 h-64" />}
          {rows.error && <p className="p-4 text-sm text-amber-300">{(rows.error as Error).message}</p>}
          {!rows.isLoading && !rows.error && groups.length === 0 && <p className="p-8 text-center text-sm text-zinc-500">No stock has this right now.</p>}
          <ul className="max-h-[70vh] divide-y divide-zinc-800/80 overflow-y-auto" aria-label="Stocks">
            {groups.map((g) => (
              <StockRow key={g.symbol} g={g} info={info} />
            ))}
          </ul>
        </section>

        <section aria-label="All patterns" className="rounded-2xl border border-zinc-800 bg-zinc-950/60 p-3">
          <p className="px-1 pb-2 text-sm font-semibold">All patterns ({patterns.length})</p>
          <ul className="grid max-h-[70vh] grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
            {patterns.map((p) => {
              const n = counts.get(p.id) ?? 0;
              const on = pattern === p.id;
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => setPattern(on ? null : p.id)}
                    className={`flex h-full w-full items-start gap-3 rounded-xl border p-2.5 text-left transition ${on ? "border-amber-400/50 bg-amber-500/10" : "border-zinc-800 hover:border-zinc-600"} ${n ? "" : "opacity-60"}`}
                  >
                    <span className="grid h-12 w-14 shrink-0 place-items-center rounded-lg bg-zinc-900">
                      <PatternGlyph shape={p.shape} size={40} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: SIDE_COLOR[p.side] }} />
                        <span className="truncate text-sm font-medium">{p.name}</span>
                      </span>
                      <span className="line-clamp-2 text-[11px] text-zinc-500">{p.about}</span>
                      <span className="text-[11px] font-medium text-zinc-300">{n ? `${n} stock${n === 1 ? "" : "s"} now` : "none now"}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
      <p className="mt-3 text-xs text-zinc-500">Tap a stock to open it in the Pattern Lab, or a pattern name to open it with that pattern (8% stop-loss, swing target at least 5% away). Forming patterns use the live price and can change until the close.</p>
    </Page>
  );
}
