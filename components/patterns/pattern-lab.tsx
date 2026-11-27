"use client";

/** Pattern Lab: how every candlestick pattern did on one stock, on its own chart.
 * Left: the pattern library (structure + record on this stock). Right: the chart with each
 * appearance marked, the picked pattern's numbers, and every time it appeared. */

import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { RequireLogin } from "@/components/auth/require-login";
import { Skeleton } from "@/components/common/price";
import { PatternChart } from "@/components/patterns/pattern-chart";
import { PatternGlyph } from "@/components/patterns/pattern-glyph";
import { Screener } from "@/components/patterns/screener";
import { endpoints } from "@/lib/api";
import type { Occurrence, PatternInfo, PatternResult, PatternSetup, PatternSide, PatternStat } from "@/lib/patterns/types";
import { histogram, ranked, ringDash, SIDE_COLOR, SIDE_LABEL } from "@/lib/patterns/view";

const HOLDS = [3, 5, 10, 20];
const YEARS = [1, 3, 5, 10, 15];
const RRS = [1, 1.5, 2, 3];
type SideFilter = "all" | PatternSide;
type Sort = "seen" | "win" | "edge";

const date = (t: number) => new Date(t * 1000).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "2-digit", timeZone: "Asia/Kolkata" });
const pct = (v: number | null | undefined, sign = true) => (v === null || v === undefined ? "—" : `${sign && v > 0 ? "+" : ""}${v.toFixed(2)}%`);
const tone = (v: number | null | undefined) => (v === null || v === undefined ? "text-zinc-400" : v > 0 ? "text-emerald-400" : v < 0 ? "text-rose-400" : "text-zinc-300");

export function PatternLabPage() {
  return (
    <RequireLogin>
      <PatternLab />
    </RequireLogin>
  );
}

function Seg<T extends string | number>({ label, value, options, onChange, fmt }: { label: string; value: T; options: T[]; onChange: (v: T) => void; fmt?: (v: T) => string }) {
  return (
    <div className="min-w-0">
      <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-violet-300/70">{label}</p>
      <div className="flex gap-1 rounded-xl bg-zinc-950/60 p-1 ring-1 ring-violet-500/15">
        {options.map((o) => (
          <button
            key={String(o)}
            type="button"
            aria-pressed={value === o}
            onClick={() => onChange(o)}
            className={`relative flex-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${value === o ? "on-accent" : "text-zinc-400 hover:text-zinc-100"}`}
          >
            {value === o && <motion.span layoutId={`seg-${label}`} className="absolute inset-0 rounded-lg bg-gradient-to-r from-violet-600 to-fuchsia-600 shadow-[0_0_18px_rgba(139,92,246,0.35)]" />}
            <span className="relative whitespace-nowrap">{fmt ? fmt(o) : String(o)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function SymbolPicker({ value, onPick }: { value: string; onPick: (s: string) => void }) {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: ["search", text], queryFn: () => endpoints.search(text), enabled: text.length >= 1, staleTime: 60_000 });
  const items = (q.data ?? []).filter((i) => i.kind === "EQ").slice(0, 8);
  return (
    <div className="relative w-full sm:w-72">
      <input
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && items[0]) {
            onPick(items[0].symbol);
            setText("");
            setOpen(false);
          }
        }}
        placeholder={`${value} · search another stock`}
        aria-label="Stock"
        className="w-full rounded-2xl border border-violet-500/30 bg-zinc-950/70 px-4 py-2.5 text-sm outline-none placeholder:text-zinc-500 focus:border-violet-400 focus:shadow-[0_0_0_3px_rgba(139,92,246,0.2)]"
      />
      {open && items.length > 0 && (
        <ul role="listbox" className="absolute z-20 mt-1 w-full overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950 py-1 shadow-2xl">
          {items.map((i) => (
            <li key={i.symbol}>
              <button
                type="button"
                role="option"
                aria-selected={false}
                onClick={() => {
                  onPick(i.symbol);
                  setText("");
                  setOpen(false);
                }}
                className="flex w-full items-baseline gap-2 px-3 py-2 text-left text-sm hover:bg-violet-500/10"
              >
                <span className="font-semibold">{i.symbol}</span>
                <span className="truncate text-xs text-zinc-500">{i.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PatternLab() {
  const [setup, setSetup] = useState<PatternSetup>(() => {
    const sym = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("symbol") : null;
    return { symbol: (sym || "RELIANCE").toUpperCase(), patterns: [], hold: 5, entry: "next_open", exit: "hold", rr: 2, years: 5 };
  });
  const [focus, setFocus] = useState<string | null>(null);
  const [picked, setPicked] = useState<Occurrence | null>(null);
  const cat = useQuery({ queryKey: ["patterns"], queryFn: endpoints.patterns, staleTime: Infinity });
  const run = useQuery({ queryKey: ["pattern-bt", setup], queryFn: () => endpoints.patternBacktest(setup), staleTime: 5 * 60_000, retry: false });
  const info = useMemo(() => new Map((cat.data ?? []).map((p) => [p.id, p])), [cat.data]);
  const stats = useMemo(() => new Map((run.data?.stats ?? []).map((s) => [s.pattern, s])), [run.data]);
  const set = (p: Partial<PatternSetup>) => {
    setSetup((s) => ({ ...s, ...p }));
    setPicked(null);
  };
  useEffect(() => {
    try {
      const u = new URL(window.location.href);
      u.searchParams.set("symbol", setup.symbol);
      window.history.replaceState(null, "", u.toString());
    } catch {
      // URL not updated; nothing else depends on it.
    }
  }, [setup.symbol]);

  const r = run.data;
  const focused = focus ? info.get(focus) : undefined;
  return (
    <div className="relative mx-auto w-full max-w-7xl px-4 pb-16 pt-6 sm:px-6">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 -top-10 -z-10 h-80 bg-[radial-gradient(ellipse_at_top_left,rgba(139,92,246,0.22),transparent_60%),radial-gradient(ellipse_at_top_right,rgba(245,158,11,0.14),transparent_55%)]" />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.22em] text-amber-300/80">
            <Link href="/backtest" className="hover:text-amber-200">
              Backtest
            </Link>
            <span className="text-zinc-600">/</span> Pattern Lab
          </p>
          <h1 className="mt-1 bg-gradient-to-r from-violet-200 via-fuchsia-200 to-amber-200 bg-clip-text text-2xl font-bold text-transparent sm:text-3xl">Candlestick Pattern Lab</h1>
          <p className="mt-1 max-w-xl text-sm text-zinc-400">Every candle pattern on one stock: where it formed, what happened next, and whether it beat an ordinary day.</p>
        </div>
        <SymbolPicker value={setup.symbol} onPick={(symbol) => set({ symbol })} />
      </div>

      <div className="mt-5 grid gap-3 rounded-3xl border border-violet-500/20 bg-gradient-to-br from-violet-500/[0.07] via-transparent to-amber-500/[0.05] p-4 backdrop-blur sm:grid-cols-2 lg:grid-cols-4">
        <Seg label="Hold for" value={setup.hold} options={HOLDS} onChange={(hold) => set({ hold })} fmt={(v) => `${v} days`} />
        <Seg label="Enter" value={setup.entry} options={["next_open", "breakout"] as const as unknown as PatternSetup["entry"][]} onChange={(entry) => set({ entry })} fmt={(v) => (v === "next_open" ? "Next open" : "On breakout")} />
        <Seg label="Exit" value={setup.exit} options={["hold", "stop_target"] as PatternSetup["exit"][]} onChange={(exit) => set({ exit })} fmt={(v) => (v === "hold" ? "After the days" : "Stop + target")} />
        <Seg label="History" value={setup.years} options={YEARS} onChange={(years) => set({ years })} fmt={(v) => `${v}Y`} />
        {setup.exit === "stop_target" && (
          <div className="sm:col-span-2 lg:col-span-4">
            <Seg label="Target (times the risk)" value={setup.rr} options={RRS} onChange={(rr) => set({ rr })} fmt={(v) => `${v}R`} />
            <p className="mt-1 text-[11px] text-zinc-500">Stop at the other end of the pattern (its low for bullish, high for bearish); exit at the target, the stop, or after {setup.hold} days.</p>
          </div>
        )}
      </div>

      <Screener
        onPick={(symbol, pattern) => {
          set({ symbol });
          setFocus(pattern);
        }}
      />

      {r && r.today.length > 0 && (
        <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} className="mt-4 flex flex-wrap items-center gap-2 rounded-2xl border border-amber-400/30 bg-amber-500/10 px-4 py-2.5 text-sm">
          <span className="font-semibold text-amber-200">Just formed on {r.symbol}:</span>
          {r.today.map((t) => (
            <button key={t.pattern + t.end_t} type="button" onClick={() => setFocus(t.pattern)} className="rounded-full px-2.5 py-0.5 text-xs font-medium" style={{ background: `${SIDE_COLOR[t.side]}22`, color: SIDE_COLOR[t.side] }}>
              {t.name} · {t.state} · {date(t.end_t)}
            </button>
          ))}
        </motion.div>
      )}

      <div className="mt-5 grid gap-5 lg:grid-cols-[330px_minmax(0,1fr)]">
        <Library patterns={cat.data ?? []} stats={stats} focus={focus} onFocus={(id) => { setFocus(id === focus ? null : id); setPicked(null); }} loading={run.isFetching} />
        <div className="min-w-0 space-y-5">
          <section className="overflow-hidden rounded-3xl border border-violet-500/20 bg-zinc-950/70 shadow-[0_0_40px_rgba(139,92,246,0.08)]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-violet-500/10 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">
                  {r ? `${r.symbol} · ${r.name}` : setup.symbol} <span className="font-normal text-zinc-500">· daily</span>
                </p>
                <p className="text-xs text-zinc-500">{focused ? `Showing ${focused.name} only` : "All patterns marked: ▲ bullish below the candle, ▼ bearish above, ● neutral"}</p>
              </div>
              {focused && (
                <button type="button" onClick={() => setFocus(null)} className="rounded-full border border-zinc-700 px-3 py-1 text-xs text-zinc-300 hover:bg-zinc-800">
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
          </section>

          <AnimatePresence mode="wait">
            {r && focused ? (
              <FocusCard key={focused.id} p={focused} s={stats.get(focused.id)} r={r} hold={setup.hold} />
            ) : r ? (
              <BestCard key="best" r={r} info={info} onFocus={setFocus} hold={setup.hold} />
            ) : null}
          </AnimatePresence>

          {r && <Occurrences r={r} info={info} focus={focus} picked={picked} onPick={setPicked} />}
          <p className="text-[11px] text-zinc-500">
            Returns are in the pattern&apos;s direction (a fall counts as a win for a bearish pattern), before charges. &quot;Edge&quot; = average return minus an ordinary {setup.hold}-day move on this stock. Past patterns do not promise future moves; paper trading only.
          </p>
        </div>
      </div>
    </div>
  );
}

function Library({ patterns, stats, focus, onFocus, loading }: { patterns: PatternInfo[]; stats: Map<string, PatternStat>; focus: string | null; onFocus: (id: string) => void; loading: boolean }) {
  const [side, setSide] = useState<SideFilter>("all");
  const [sort, setSort] = useState<Sort>("seen");
  const [q, setQ] = useState("");
  const list = patterns
    .filter((p) => side === "all" || p.side === side)
    .filter((p) => !q || p.name.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => {
      const sa = stats.get(a.id);
      const sb = stats.get(b.id);
      const key = (s?: PatternStat) => (sort === "seen" ? (s?.seen ?? -1) : sort === "win" ? (s?.trades ? (s.win_rate ?? -1) : -1) : s?.trades ? (s.edge ?? -99) : -99);
      return key(sb) - key(sa) || a.name.localeCompare(b.name);
    });
  return (
    <aside className="rounded-3xl border border-violet-500/20 bg-zinc-950/70 p-3 lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:overflow-hidden" aria-label="Pattern library">
      <div className="flex items-center justify-between px-1">
        <p className="text-sm font-semibold">Pattern library</p>
        <span className="text-[11px] text-zinc-500">{loading ? "testing…" : `${patterns.length} patterns`}</span>
      </div>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a pattern" aria-label="Find a pattern" className="mt-2 w-full rounded-xl border border-zinc-800 bg-zinc-900/70 px-3 py-1.5 text-sm outline-none focus:border-violet-500/60" />
      <div className="mt-2 flex gap-1 text-[11px]">
        {(["all", "bull", "bear", "neutral"] as SideFilter[]).map((s) => (
          <button key={s} type="button" aria-pressed={side === s} onClick={() => setSide(s)} className={`flex-1 rounded-lg px-2 py-1 font-medium ${side === s ? "bg-violet-500/20 text-violet-200" : "text-zinc-500 hover:text-zinc-300"}`}>
            {s === "all" ? "All" : SIDE_LABEL[s]}
          </button>
        ))}
      </div>
      <div className="mt-1 flex gap-1 text-[11px] text-zinc-500">
        <span className="px-1 py-1">Sort:</span>
        {(["seen", "win", "edge"] as Sort[]).map((s) => (
          <button key={s} type="button" aria-pressed={sort === s} onClick={() => setSort(s)} className={`rounded-lg px-2 py-1 ${sort === s ? "text-amber-300" : "hover:text-zinc-300"}`}>
            {s === "seen" ? "Most seen" : s === "win" ? "Win rate" : "Edge"}
          </button>
        ))}
      </div>
      <ul className="mt-2 max-h-[26rem] space-y-1 overflow-y-auto pr-1 lg:max-h-[calc(100vh-17rem)]">
        {list.map((p) => {
          const s = stats.get(p.id);
          const on = focus === p.id;
          return (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => onFocus(p.id)}
                aria-pressed={on}
                className={`flex w-full items-center gap-3 rounded-2xl border px-2.5 py-2 text-left transition ${on ? "border-amber-400/50 bg-amber-500/10 shadow-[0_0_20px_rgba(245,158,11,0.12)]" : "border-transparent hover:border-violet-500/20 hover:bg-violet-500/5"} ${s ? "" : "opacity-55"}`}
              >
                <span className="grid h-12 w-16 shrink-0 place-items-center rounded-xl bg-zinc-900/80 ring-1 ring-zinc-800">
                  <PatternGlyph shape={p.shape} size={40} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: SIDE_COLOR[p.side] }} />
                    <span className="truncate text-sm font-medium">{p.name}</span>
                  </span>
                  <span className="text-[11px] text-zinc-500">
                    {s ? (
                      <>
                        {s.seen}× seen
                        {s.trades ? (
                          <>
                            {" · "}
                            <span className={(s.win_rate ?? 0) >= 50 ? "text-emerald-400" : "text-rose-400"}>{s.win_rate?.toFixed(0)}% win</span>
                          </>
                        ) : null}
                      </>
                    ) : (
                      "not seen here"
                    )}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}

function Kpi({ label, value, cls = "", sub }: { label: string; value: string; cls?: string; sub?: string }) {
  return (
    <div className="rounded-2xl bg-zinc-900/60 p-3 ring-1 ring-zinc-800/80">
      <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-zinc-500">{label}</p>
      <p className={`mt-1 text-lg font-semibold tabular-nums ${cls}`}>{value}</p>
      {sub && <p className="text-[11px] text-zinc-500">{sub}</p>}
    </div>
  );
}

function FocusCard({ p, s, r, hold }: { p: PatternInfo; s: PatternStat | undefined; r: PatternResult; hold: number }) {
  const rets = r.occurrences.filter((o) => o.pattern === p.id && o.trade).map((o) => o.trade!.ret);
  const bins = histogram(rets, 14);
  const peak = Math.max(1, ...bins.map((b) => b.n));
  const win = s?.win_rate ?? 0;
  return (
    <motion.section initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="rounded-3xl border border-amber-400/25 bg-gradient-to-br from-amber-500/[0.06] via-zinc-950/80 to-violet-500/[0.06] p-5" aria-label={`${p.name} on ${r.symbol}`}>
      <div className="flex flex-wrap items-start gap-5">
        <div className="grid h-32 w-40 shrink-0 place-items-center rounded-2xl bg-zinc-950/80 ring-1 ring-amber-400/20">
          <PatternGlyph shape={p.shape} size={96} label={`${p.name} structure`} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-bold">{p.name}</h2>
            <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: `${SIDE_COLOR[p.side]}22`, color: SIDE_COLOR[p.side] }}>
              {SIDE_LABEL[p.side]}
            </span>
            <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-[11px] text-zinc-300">
              {p.bars} candle{p.bars > 1 ? "s" : ""} · {p.kind}
            </span>
          </div>
          <p className="mt-1.5 max-w-2xl text-sm text-zinc-300">{p.about}</p>
        </div>
        {s && s.trades > 0 && (
          <div className="relative grid h-28 w-28 shrink-0 place-items-center" aria-label={`Win rate ${win.toFixed(0)}%`}>
            <svg viewBox="0 0 100 100" className="absolute inset-0 -rotate-90">
              <circle cx="50" cy="50" r="42" fill="none" stroke="rgba(113,113,122,0.25)" strokeWidth="9" />
              <circle cx="50" cy="50" r="42" fill="none" stroke={win >= 50 ? "#34d399" : "#fb7185"} strokeWidth="9" strokeLinecap="round" strokeDasharray={ringDash(win, 42)} />
            </svg>
            <div className="text-center">
              <p className="text-2xl font-bold tabular-nums">{win.toFixed(0)}%</p>
              <p className="text-[10px] uppercase tracking-wide text-zinc-500">win rate</p>
            </div>
          </div>
        )}
      </div>

      {!s ? (
        <p className="mt-4 text-sm text-zinc-400">This pattern did not form on {r.symbol} in the last {r.years} years.</p>
      ) : (
        <>
          <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Kpi label="Seen" value={`${s.seen}×`} sub={s.untriggered ? `${s.untriggered} never broke out` : `${s.trades} tested`} />
            <Kpi label={`Avg ${hold}-day return`} value={pct(s.avg_ret)} cls={tone(s.avg_ret)} sub={`median ${pct(s.median_ret)}`} />
            <Kpi label="Edge vs normal day" value={pct(s.edge)} cls={tone(s.edge)} sub={`normal ${hold}-day move ${pct(p.side === "bear" ? -r.baseline : r.baseline)}`} />
            <Kpi label="Profit factor" value={s.profit_factor === null ? "—" : s.profit_factor.toFixed(2)} cls={s.profit_factor !== null && s.profit_factor >= 1 ? "text-emerald-400" : "text-rose-400"} sub={`best ${pct(s.best)} · worst ${pct(s.worst)}`} />
          </div>
          <div className="mt-4 grid gap-4 md:grid-cols-[minmax(0,1fr)_220px]">
            <div>
              <p className="text-xs font-medium text-zinc-400">Return after each appearance</p>
              {bins.length ? (
                <div className="mt-2 flex h-28 items-end gap-1" role="img" aria-label="Histogram of returns">
                  {bins.map((b) => (
                    <div key={b.from} className="flex h-full flex-1 items-end">
                      <div className="w-full rounded-t-md" style={{ height: `${(b.n / peak) * 100}%`, minHeight: b.n ? 4 : 0, background: b.from >= 0 ? "#34d399" : "#fb7185", opacity: 0.85 }} title={`${b.from}% to ${b.to}%: ${b.n}`} />
                    </div>
                  ))}
                </div>
              ) : (
                <p className="mt-2 text-xs text-zinc-500">No completed trades.</p>
              )}
              {bins.length > 0 && (
                <div className="mt-1 flex justify-between text-[10px] text-zinc-500">
                  <span>{bins[0].from}%</span>
                  <span>0%</span>
                  <span>{bins[bins.length - 1].to}%</span>
                </div>
              )}
            </div>
            <div className="space-y-2 text-xs">
              <p className="font-medium text-zinc-400">While held (average)</p>
              <Bar label="Best move" v={s.avg_mfe ?? 0} max={Math.max(Math.abs(s.avg_mfe ?? 0), Math.abs(s.avg_mae ?? 0), 0.1)} good />
              <Bar label="Worst move" v={s.avg_mae ?? 0} max={Math.max(Math.abs(s.avg_mfe ?? 0), Math.abs(s.avg_mae ?? 0), 0.1)} />
              {(s.targets > 0 || s.stops > 0) && (
                <p className="text-zinc-400">
                  Target hit <span className="text-emerald-400">{s.targets}</span> · stop hit <span className="text-rose-400">{s.stops}</span>
                </p>
              )}
            </div>
          </div>
        </>
      )}
    </motion.section>
  );
}

function Bar({ label, v, max, good = false }: { label: string; v: number; max: number; good?: boolean }) {
  return (
    <div>
      <div className="flex justify-between text-zinc-500">
        <span>{label}</span>
        <span className={good ? "text-emerald-400" : "text-rose-400"}>{pct(v)}</span>
      </div>
      <div className="mt-1 h-2 rounded-full bg-zinc-800">
        <div className={`h-2 rounded-full ${good ? "bg-emerald-400" : "bg-rose-400"}`} style={{ width: `${Math.min(100, (Math.abs(v) / max) * 100)}%` }} />
      </div>
    </div>
  );
}

function BestCard({ r, info, onFocus, hold }: { r: PatternResult; info: Map<string, PatternInfo>; onFocus: (id: string) => void; hold: number }) {
  const best = ranked(r.stats).slice(0, 8);
  const seen = r.stats.reduce((a, s) => a + s.seen, 0);
  return (
    <motion.section initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="rounded-3xl border border-violet-500/20 bg-zinc-950/70 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">What worked on {r.symbol}</h2>
        <p className="text-xs text-zinc-500">
          {seen} patterns found in {r.years}Y · {r.stats.length} kinds · ranked by edge over a normal {hold}-day move (5+ trades)
        </p>
      </div>
      {best.length ? (
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">
          {best.map((s, i) => {
            const p = info.get(s.pattern);
            return (
              <li key={s.pattern}>
                <button type="button" onClick={() => onFocus(s.pattern)} className="flex w-full items-center gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-2.5 text-left hover:border-amber-400/40">
                  <span className="w-5 text-center text-xs text-zinc-500">{i + 1}</span>
                  {p && <PatternGlyph shape={p.shape} size={34} />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{s.name}</span>
                    <span className="text-[11px] text-zinc-500">
                      {s.trades} trades · <span className={(s.win_rate ?? 0) >= 50 ? "text-emerald-400" : "text-rose-400"}>{s.win_rate?.toFixed(0)}% win</span>
                    </span>
                  </span>
                  <span className={`text-sm font-semibold tabular-nums ${tone(s.edge)}`}>{pct(s.edge)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-zinc-400">Too few pattern trades here to rank; try a longer history.</p>
      )}
    </motion.section>
  );
}

function Occurrences({ r, info, focus, picked, onPick }: { r: PatternResult; info: Map<string, PatternInfo>; focus: string | null; picked: Occurrence | null; onPick: (o: Occurrence) => void }) {
  const [all, setAll] = useState(false);
  const rows = r.occurrences.filter((o) => !focus || o.pattern === focus).slice().reverse();
  const shown = all ? rows : rows.slice(0, 25);
  return (
    <section className="overflow-hidden rounded-3xl border border-zinc-800 bg-zinc-950/70" aria-label="Every appearance">
      <div className="flex items-center justify-between px-4 py-3">
        <h2 className="text-sm font-semibold">Every appearance ({rows.length})</h2>
        <span className="text-[11px] text-zinc-500">Tap a row to see it on the chart</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="text-[10px] uppercase tracking-wide text-zinc-500">
            <tr className="border-y border-zinc-800/80">
              <th className="px-4 py-2 text-left font-medium">Formed</th>
              <th className="px-2 py-2 text-left font-medium">Pattern</th>
              <th className="px-2 py-2 text-right font-medium">Entry → exit</th>
              <th className="px-2 py-2 text-right font-medium">Return</th>
              <th className="px-2 py-2 text-right font-medium">Best / worst</th>
              <th className="px-4 py-2 text-right font-medium">Result</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((o) => {
              const t = o.trade;
              const on = picked === o;
              return (
                <tr key={`${o.pattern}-${o.end_t}`} onClick={() => onPick(o)} className={`cursor-pointer border-b border-zinc-900 ${on ? "bg-amber-500/10" : "hover:bg-violet-500/5"}`}>
                  <td className="px-4 py-2 tabular-nums text-zinc-300">{date(o.end_t)}</td>
                  <td className="px-2 py-2">
                    <span className="flex items-center gap-1.5">
                      <span className="h-1.5 w-1.5 rounded-full" style={{ background: SIDE_COLOR[o.side] }} />
                      {info.get(o.pattern)?.name ?? o.pattern}
                    </span>
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums text-zinc-400">{t ? `${t.entry.toFixed(2)} → ${t.exit.toFixed(2)}` : "—"}</td>
                  <td className={`px-2 py-2 text-right font-medium tabular-nums ${tone(t?.ret)}`}>{t ? pct(t.ret) : "—"}</td>
                  <td className="px-2 py-2 text-right text-xs tabular-nums text-zinc-500">{t ? `${pct(t.mfe)} / ${pct(t.mae)}` : "—"}</td>
                  <td className="px-4 py-2 text-right">
                    <span className={`rounded-full px-2 py-0.5 text-[11px] ${!t ? "bg-zinc-800 text-zinc-400" : t.outcome === "target" ? "bg-emerald-500/15 text-emerald-300" : t.outcome === "stop" ? "bg-rose-500/15 text-rose-300" : t.ret > 0 ? "bg-emerald-500/10 text-emerald-300" : "bg-rose-500/10 text-rose-300"}`}>
                      {!t ? (o.side === "neutral" ? "not traded" : "no entry") : t.outcome === "time" ? (t.ret > 0 ? "win" : "loss") : t.outcome}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rows.length > 25 && (
        <button type="button" onClick={() => setAll(!all)} className="w-full border-t border-zinc-800 py-2 text-xs text-violet-300 hover:bg-violet-500/5">
          {all ? "Show fewer" : `Show all ${rows.length}`}
        </button>
      )}
    </section>
  );
}
