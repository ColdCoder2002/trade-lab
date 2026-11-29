"use client";

/** Pattern Lab: every candlestick pattern on one stock's daily chart, and what happened after.
 * Four fixed ways to trade them (A1 / A2 / B1 / B2, backend/analytics/patterns/rules.py) side by
 * side; the picked one drives the chart, cards and table: each appearance says whether its trade
 * was taken and why, and how it ended. Parts live in components/patterns/lab/. */

import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";

import { RequireLogin } from "@/components/auth/require-login";
import { Skeleton } from "@/components/common/price";
import { Approaches } from "@/components/patterns/lab/approaches";
import { BestCard } from "@/components/patterns/lab/best-card";
import { Seg, SymbolPicker } from "@/components/patterns/lab/controls";
import { FocusCard } from "@/components/patterns/lab/focus-card";
import { Library } from "@/components/patterns/lab/library";
import { Occurrences, PickedStrip } from "@/components/patterns/lab/occurrences";
import { TopCard } from "@/components/patterns/lab/top-card";
import { PatternChart } from "@/components/patterns/pattern-chart";
import { endpoints } from "@/lib/api";
import { APPROACH_INFO, compare, pickApproach, readApproach } from "@/lib/patterns/approach";
import { confirmView } from "@/lib/patterns/confirm";
import { date } from "@/lib/patterns/format";
import type { ApproachCode, Occurrence, PatternSetup } from "@/lib/patterns/types";
import { RULE_TEXT, SIDE_COLOR } from "@/lib/patterns/view";

const YEARS = [1, 3, 5, 10, 15];
const MIN_CONF = [0, 3, 4, 5];

export function PatternLabPage() {
  return (
    <RequireLogin>
      <Suspense>
        <PatternLab />
      </Suspense>
    </RequireLogin>
  );
}

function PatternLab() {
  const params = useSearchParams();
  const urlSymbol = (params.get("symbol") || "RELIANCE").toUpperCase();
  const urlPattern = params.get("pattern");
  const [setup, setSetup] = useState<PatternSetup>(() => ({ symbol: urlSymbol, patterns: [], years: 5 }));
  const [focus, setFocus] = useState<string | null>(urlPattern);
  const [picked, setPicked] = useState<Occurrence | null>(null);
  const [minConf, setMinConf] = useState(0);
  const [code, setCode] = useState<ApproachCode>(() => readApproach(params.get("approach")));
  // The page is kept alive between visits (cacheComponents), so a link to another stock or
  // pattern arrives as new URL params, not a fresh mount: follow them.
  const urlKey = `${urlSymbol}|${urlPattern ?? ""}`;
  const [seenUrl, setSeenUrl] = useState(urlKey);
  if (urlKey !== seenUrl) {
    setSeenUrl(urlKey);
    if (urlSymbol !== setup.symbol) setSetup((s) => ({ ...s, symbol: urlSymbol }));
    if (urlPattern !== focus) setFocus(urlPattern);
    setPicked(null);
  }
  const cat = useQuery({ queryKey: ["patterns"], queryFn: endpoints.patterns, staleTime: Infinity });
  const run = useQuery({ queryKey: ["pattern-bt", setup], queryFn: () => endpoints.patternBacktest(setup), staleTime: 5 * 60_000, retry: false });
  const edges = useQuery({ queryKey: ["pattern-edges", setup.symbol], queryFn: () => endpoints.patternEdges(setup.symbol), staleTime: 30 * 60_000, retry: false });
  const info = useMemo(() => new Map((cat.data ?? []).map((p) => [p.id, p])), [cat.data]);
  const tops = useMemo(() => new Map((edges.data?.rows ?? []).filter((e) => e.rank !== null).map((e) => [e.pattern, e.rank as number])), [edges.data]);
  const r = useMemo(() => (run.data ? confirmView(pickApproach(run.data, code), minConf) : undefined), [run.data, code, minConf]);
  const rec = useMemo(() => (run.data ? compare(run.data, focus, minConf) : null), [run.data, focus, minConf]);
  const stats = useMemo(() => new Map((r?.stats ?? []).map((s) => [s.pattern, s])), [r]);
  const set = (p: Partial<PatternSetup>) => {
    setSetup((s) => ({ ...s, ...p }));
    setPicked(null);
  };
  useEffect(() => {
    try {
      const u = new URL(window.location.href);
      u.searchParams.set("symbol", setup.symbol);
      if (focus) u.searchParams.set("pattern", focus);
      else u.searchParams.delete("pattern");
      u.searchParams.set("approach", code);
      window.history.replaceState(null, "", u.toString());
    } catch {
      // URL not updated; nothing else depends on it.
    }
  }, [setup.symbol, focus, code]);

  const focused = focus ? info.get(focus) : undefined;
  return (
    <div className="mx-auto w-full max-w-7xl px-4 pb-16 pt-6 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.22em] text-zinc-500">
            <Link href="/backtest" className="hover:text-zinc-300">
              Backtest
            </Link>
            <span className="text-zinc-600">/</span> Candlestick patterns
          </p>
          <h1 className="mt-1 text-2xl font-bold sm:text-3xl">Candlestick pattern backtest</h1>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <SymbolPicker value={setup.symbol} onPick={(symbol) => set({ symbol })} />
          <Seg label="History (1D candles)" value={setup.years} options={YEARS} onChange={(years) => set({ years })} fmt={(v) => `${v}Y`} />
          <Seg
            label="Min confirmations"
            value={minConf}
            options={MIN_CONF}
            onChange={(v) => {
              setMinConf(v);
              setPicked(null);
            }}
            fmt={(v) => (v ? `${v}+` : "Any")}
          />
        </div>
      </div>

      <p className="mt-4 rounded-2xl border border-zinc-800 bg-zinc-950/60 px-4 py-2.5 text-xs leading-relaxed text-zinc-300" data-testid="rule">
        <span className="font-semibold text-amber-200">Rules (same for every stock and pattern): </span>
        {r?.rule ?? RULE_TEXT}
        {minConf > 0 && <span className="text-sky-300"> Counting only appearances with at least {minConf} of 7 confirmations.</span>}
      </p>

      {r && r.today.length > 0 && (
        <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} className="mt-4 flex flex-wrap items-center gap-2 rounded-2xl border border-amber-400/30 bg-amber-500/10 px-4 py-2.5 text-sm">
          <span className="font-semibold text-amber-200">Just formed on {r.symbol}:</span>
          {r.today.map((t) => (
            <button key={t.pattern + t.end_t} type="button" onClick={() => setFocus(t.pattern)} className="rounded-full px-2.5 py-0.5 text-xs font-medium" style={{ background: `${SIDE_COLOR[t.side]}22`, color: SIDE_COLOR[t.side] }}>
              {t.name} · Formed {date(t.end_t)}{t.broke_t ? ` · broke out ${date(t.broke_t)}` : ""}
            </button>
          ))}
        </motion.div>
      )}

      <div className="mt-4">
        <TopCard
          data={edges.data}
          symbol={setup.symbol}
          info={info}
          focus={focus}
          onFocus={(id) => {
            setFocus(id);
            setPicked(null);
          }}
        />
      </div>

      <div className="mt-4">
        <Approaches
          info={run.data?.approaches ?? APPROACH_INFO}
          rec={rec}
          value={code}
          onChange={(c) => {
            setCode(c);
            setPicked(null);
          }}
          scope={focused ? focused.name : `all patterns on ${setup.symbol}`}
        />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[330px_minmax(0,1fr)]">
        <Library
          patterns={cat.data ?? []}
          stats={stats}
          focus={focus}
          tops={tops}
          onFocus={(id) => {
            setFocus(id === focus ? null : id);
            setPicked(null);
          }}
          loading={run.isFetching}
        />
        <div className="min-w-0 space-y-5">
          <section className="overflow-hidden rounded-3xl border border-zinc-800 bg-zinc-950/70">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">
                  {r ? `${r.symbol} · ${r.name}` : setup.symbol} <span className="font-normal text-zinc-500">· 1D · {setup.years}Y · {code}</span>
                </p>
                <p className="text-xs text-zinc-500">{focused ? `${focused.name}: tap a marker or a row to see its trade` : "▲ bullish below the candle · ▼ bearish above · ● neutral. Tap a marker."}</p>
              </div>
              {focused && (
                <button
                  type="button"
                  onClick={() => {
                    setFocus(null);
                    setPicked(null);
                  }}
                  className="rounded-full border border-zinc-700 px-3 py-1 text-xs text-zinc-300 hover:bg-zinc-800"
                >
                  Show all patterns
                </button>
              )}
            </div>
            {run.error ? (
              <p className="grid h-80 place-items-center px-6 text-center text-sm text-rose-300">{(run.error as Error).message}</p>
            ) : r ? (
              <PatternChart candles={r.candles} occurrences={r.occurrences} info={info} focus={focus} picked={picked} onPick={setPicked} />
            ) : (
              <Skeleton className="m-4 h-80" />
            )}
            {picked && <PickedStrip o={picked} info={info} min={r?.min_target_r} limits={r?.limits} />}
          </section>

          <AnimatePresence mode="wait">
            {r && focused ? <FocusCard key={focused.id} p={focused} s={stats.get(focused.id)} r={r} /> : r ? <BestCard key="best" r={r} info={info} onFocus={setFocus} /> : null}
          </AnimatePresence>

          {r && <Occurrences r={r} info={info} focus={focus} picked={picked} onPick={setPicked} />}
          <p className="text-[11px] text-zinc-500">
            Returns are after charges and slippage on ₹1,00,000 a trade. Bearish patterns are shown, not traded (holding a short overnight needs futures or options). Past patterns do not promise future moves; paper trading only.
          </p>
        </div>
      </div>
    </div>
  );
}
