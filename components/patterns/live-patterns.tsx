"use client";

/** Candlestick patterns across the Nifty 500. `LivePatternsCard` is the home preview;
 * `LivePatternsPage` lists which stock has which pattern (forming on today's candle or
 * confirmed) on the left, and every pattern on the right to filter by. */

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";

import { Page, RequireLogin } from "@/components/auth/require-login";
import { Skeleton } from "@/components/common/price";
import { PatternGlyph } from "@/components/patterns/pattern-glyph";
import { useLiveWindow } from "@/hooks/live";
import { endpoints } from "@/lib/api";
import type { LiveRow, PatternInfo } from "@/lib/patterns/types";
import { filterLive, SIDE_COLOR, SIDE_LABEL, STATE_LABEL, type StateFilter } from "@/lib/patterns/view";

type Side = "all" | "bull" | "bear";

const STATE_VALUES: StateFilter[] = ["all", "forming", "confirmed"];
const SIDE_VALUES: Side[] = ["all", "bull", "bear"];

/** `/patterns` link that keeps the card's filters. */
export function patternsHref(state: StateFilter, side: Side): string {
  const q = new URLSearchParams();
  if (state !== "all") q.set("state", state);
  if (side !== "all") q.set("side", side);
  const qs = q.toString();
  return qs ? `/patterns?${qs}` : "/patterns";
}

const day = (d: string) => new Date(`${d}T00:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

function useLive() {
  const live = useLiveWindow();
  const cat = useQuery({ queryKey: ["patterns"], queryFn: endpoints.patterns, staleTime: Infinity });
  const rows = useQuery({ queryKey: ["patterns-live"], queryFn: endpoints.patternsLive, refetchInterval: live ? 60_000 : false, staleTime: 60_000 });
  const info = useMemo(() => new Map((cat.data ?? []).map((p) => [p.id, p])), [cat.data]);
  return { cat, rows, info };
}

function Chips<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          onClick={() => onChange(v)}
          className={`rounded-full border px-3.5 py-1.5 text-sm transition ${value === v ? "border-sky-500 bg-sky-600 text-white" : "border-zinc-700 text-zinc-300 hover:border-zinc-500"}`}
        >
          {text}
        </button>
      ))}
    </div>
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

function Row({ r, p }: { r: LiveRow; p?: PatternInfo }) {
  const forming = r.state === "forming";
  return (
    <li>
      <Link href={`/backtest/patterns?symbol=${encodeURIComponent(r.symbol)}&pattern=${r.pattern}`} className="flex items-center gap-4 px-4 py-3.5 transition-colors hover:bg-zinc-900/60">
        <span className="grid h-12 w-14 shrink-0 place-items-center">{p && <PatternGlyph shape={p.shape} size={44} />}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm">
            <span className="font-semibold">{r.symbol}</span> <span className="text-zinc-400">{r.name}</span>
          </span>
          <span className="mt-0.5 flex flex-wrap items-center gap-2">
            <span className="font-medium">{r.pattern_name}</span>
            <span className="rounded-full px-2 py-0.5 text-xs font-medium" style={{ background: `${SIDE_COLOR[r.side]}22`, color: SIDE_COLOR[r.side] }}>
              {SIDE_LABEL[r.side]}
            </span>
            <span className={`rounded-full border px-2 py-0.5 text-xs ${forming ? "border-amber-400/40 bg-amber-500/10 text-amber-300" : "border-zinc-700 text-zinc-300"}`}>{STATE_LABEL[r.state] ?? r.state}</span>
          </span>
          <span className="mt-0.5 block text-xs text-zinc-500">
            {day(r.day)}
            {forming && <span className="text-amber-300/90"> · can change until the 3:30 PM close</span>}
          </span>
        </span>
      </Link>
    </li>
  );
}

/** Home page preview: the first rows with the same filters, and a link to the full page. */
export function LivePatternsCard() {
  const { rows, info } = useLive();
  const [state, setState] = useState<StateFilter>("all");
  const [side, setSide] = useState<Side>("all");
  const list = filterLive(rows.data?.rows ?? [], state, side);
  return (
    <section aria-label="Candlestick patterns">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">Candlestick patterns</h2>
          <p className="text-sm text-zinc-500">Nifty 500 · today&apos;s candle and the last sessions</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Chips label="Pattern state" value={state} options={STATES} onChange={setState} />
          <Chips label="Pattern side" value={side} options={SIDES} onChange={setSide} />
        </div>
      </div>
      <div className="mt-3 overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950/60">
        {rows.isLoading && <Skeleton className="m-4 h-40" />}
        {rows.error && <p className="p-4 text-sm text-amber-300">{(rows.error as Error).message}</p>}
        {!rows.isLoading && !rows.error && list.length === 0 && <p className="p-6 text-center text-sm text-zinc-500">No patterns here right now.</p>}
        <ul className="divide-y divide-zinc-800/80">
          {list.slice(0, 5).map((r) => (
            <Row key={`${r.symbol}-${r.pattern}-${r.day}`} r={r} p={info.get(r.pattern)} />
          ))}
        </ul>
        <Link href={patternsHref(state, side)} className="block border-t border-zinc-800 px-4 py-3 text-center text-sm font-medium text-sky-300 hover:bg-zinc-900/60">
          See all candlestick patterns{rows.data ? ` (${list.length})` : ""} →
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
  const [state, setState] = useState<StateFilter>(urlState);
  const [side, setSide] = useState<Side>(urlSide);
  const [pattern, setPattern] = useState<string | null>(null);
  // kept alive between visits (cacheComponents): a new "See all" link brings new filters
  const urlKey = `${urlState}|${urlSide}`;
  const [seenUrl, setSeenUrl] = useState(urlKey);
  if (urlKey !== seenUrl) {
    setSeenUrl(urlKey);
    setState(urlState);
    setSide(urlSide);
    setPattern(null);
  }
  useEffect(() => {
    try {
      const want = patternsHref(state, side);
      if (window.location.pathname + window.location.search !== want) window.history.replaceState(null, "", want);
    } catch {
      // URL not updated; the filters still work.
    }
  }, [state, side]);
  const all = useMemo(() => rows.data?.rows ?? [], [rows.data]);
  const list = filterLive(all, state, side, pattern);
  const counts = useMemo(() => {
    const c = new Map<string, number>();
    for (const r of filterLive(all, state, side)) c.set(r.pattern, (c.get(r.pattern) ?? 0) + 1);
    return c;
  }, [all, state, side]);
  const patterns = (cat.data ?? []).filter((p) => side === "all" || p.side === side).sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0) || a.name.localeCompare(b.name));
  const picked = pattern ? info.get(pattern) : undefined;

  return (
    <Page>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Candlestick patterns</h1>
          <p className="mt-1 text-sm text-zinc-500">
            Nifty 500 stocks · {rows.data?.market_open ? "today's candle is live (forming)" : "market closed"}
            {rows.data?.days.length ? ` · sessions: ${rows.data.days.map(day).join(", ")}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Chips label="Pattern state" value={state} options={STATES} onChange={setState} />
          <Chips label="Pattern side" value={side} options={SIDES} onChange={setSide} />
        </div>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <section aria-label="Stocks with patterns" className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950/60">
          <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-3">
            <p className="text-sm font-semibold">
              {picked ? `${picked.name}: ` : ""}
              {list.length} stock{list.length === 1 ? "" : "s"}
            </p>
            {picked && (
              <button type="button" onClick={() => setPattern(null)} className="rounded-full border border-zinc-700 px-3 py-1 text-xs text-zinc-300 hover:bg-zinc-800">
                All patterns
              </button>
            )}
          </div>
          {rows.isLoading && <Skeleton className="m-4 h-64" />}
          {rows.error && <p className="p-4 text-sm text-amber-300">{(rows.error as Error).message}</p>}
          {!rows.isLoading && !rows.error && list.length === 0 && <p className="p-8 text-center text-sm text-zinc-500">No stock has this right now.</p>}
          <ul className="max-h-[70vh] divide-y divide-zinc-800/80 overflow-y-auto">
            {list.map((r) => (
              <Row key={`${r.symbol}-${r.pattern}-${r.day}`} r={r} p={info.get(r.pattern)} />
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
      <p className="mt-3 text-xs text-zinc-500">Tap a stock to backtest that pattern on it (8% stop-loss, swing-high target). Forming patterns use the live price and can change until the close.</p>
    </Page>
  );
}
