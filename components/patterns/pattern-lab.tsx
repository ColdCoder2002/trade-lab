"use client";

/** Pattern Lab: every candlestick pattern on one stock's daily chart, and what happened after.
 * One fixed rule: buy at the next open (sell short after a bearish pattern), stop-loss 8% away,
 * target the last swing high (low), no time limit. Each appearance says whether the trade was
 * taken and why, and how it ended. */

import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";

import { RequireLogin } from "@/components/auth/require-login";
import { Skeleton } from "@/components/common/price";
import { PatternChart } from "@/components/patterns/pattern-chart";
import { PatternGlyph } from "@/components/patterns/pattern-glyph";
import { endpoints } from "@/lib/api";
import type { Occurrence, PatternInfo, PatternResult, PatternSetup, PatternSide, PatternStat } from "@/lib/patterns/types";
import { OUTCOME_LABEL, ranked, RULE_TEXT, ringDash, SIDE_COLOR, SIDE_LABEL, SKIP_LABEL, SKIP_SHORT } from "@/lib/patterns/view";

const YEARS = [1, 3, 5, 10, 15];
type SideFilter = "all" | PatternSide;
type Sort = "seen" | "win";

const date = (t: number) => new Date(t * 1000).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "2-digit", timeZone: "Asia/Kolkata" });
const pct = (v: number | null | undefined, sign = true) => (v === null || v === undefined ? "—" : `${sign && v > 0 ? "+" : ""}${v.toFixed(2)}%`);
const tone = (v: number | null | undefined) => (v === null || v === undefined ? "text-zinc-400" : v > 0 ? "text-emerald-400" : v < 0 ? "text-rose-400" : "text-zinc-300");

export function PatternLabPage() {
  return (
    <RequireLogin>
      <Suspense>
        <PatternLab />
      </Suspense>
    </RequireLogin>
  );
}

function Seg<T extends string | number>({ label, value, options, onChange, fmt }: { label: string; value: T; options: T[]; onChange: (v: T) => void; fmt?: (v: T) => string }) {
  return (
    <div className="min-w-0">
      <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">{label}</p>
      <div className="flex gap-1 rounded-xl bg-zinc-950/60 p-1 ring-1 ring-zinc-800">
        {options.map((o) => (
          <button
            key={String(o)}
            type="button"
            aria-pressed={value === o}
            onClick={() => onChange(o)}
            className={`relative flex-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${value === o ? "on-accent" : "text-zinc-400 hover:text-zinc-100"}`}
          >
            {value === o && <motion.span layoutId={`seg-${label}`} className="absolute inset-0 rounded-lg bg-emerald-600" />}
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
      <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">Stock</p>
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
        placeholder={`${value} · type another stock`}
        aria-label="Stock"
        className="w-full rounded-xl border border-zinc-700 bg-zinc-950/70 px-4 py-2 text-sm outline-none placeholder:text-zinc-400 focus:border-emerald-500"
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
                className="flex w-full items-baseline gap-2 px-3 py-2 text-left text-sm hover:bg-zinc-800"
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
  const params = useSearchParams();
  const [setup, setSetup] = useState<PatternSetup>(() => ({ symbol: (params.get("symbol") || "RELIANCE").toUpperCase(), patterns: [], years: 5 }));
  const [focus, setFocus] = useState<string | null>(() => params.get("pattern"));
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
      if (focus) u.searchParams.set("pattern", focus);
      else u.searchParams.delete("pattern");
      window.history.replaceState(null, "", u.toString());
    } catch {
      // URL not updated; nothing else depends on it.
    }
  }, [setup.symbol, focus]);

  const r = run.data;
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
          <p className="mt-1 max-w-xl text-sm text-zinc-400">Type a stock: see every candle pattern on its daily chart, whether the stock went up or down after it, and how a trade on it ended.</p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <SymbolPicker value={setup.symbol} onPick={(symbol) => set({ symbol })} />
          <Seg label="History (1D candles)" value={setup.years} options={YEARS} onChange={(years) => set({ years })} fmt={(v) => `${v}Y`} />
        </div>
      </div>

      <p className="mt-4 rounded-2xl border border-zinc-800 bg-zinc-950/60 px-4 py-2.5 text-xs leading-relaxed text-zinc-300" data-testid="rule">
        <span className="font-semibold text-amber-200">Rule: </span>
        {RULE_TEXT}
      </p>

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
        <Library
          patterns={cat.data ?? []}
          stats={stats}
          focus={focus}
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
                  {r ? `${r.symbol} · ${r.name}` : setup.symbol} <span className="font-normal text-zinc-500">· 1D · {setup.years}Y</span>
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
            {picked && <PickedStrip o={picked} info={info} />}
          </section>

          <AnimatePresence mode="wait">
            {r && focused ? <FocusCard key={focused.id} p={focused} s={stats.get(focused.id)} r={r} /> : r ? <BestCard key="best" r={r} info={info} onFocus={setFocus} /> : null}
          </AnimatePresence>

          {r && <Occurrences r={r} info={info} focus={focus} picked={picked} onPick={setPicked} />}
          <p className="text-[11px] text-zinc-500">
            Returns are before charges and in the pattern&apos;s direction (after a bearish pattern a fall is a gain; holding a short overnight needs futures or options). Past patterns do not promise future moves; paper trading only.
          </p>
        </div>
      </div>
    </div>
  );
}

/** One line under the chart for the picked appearance. */
function PickedStrip({ o, info }: { o: Occurrence; info: Map<string, PatternInfo> }) {
  const t = o.trade;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-zinc-800/80 px-4 py-2.5 text-xs" data-testid="picked">
      <span className="font-semibold" style={{ color: SIDE_COLOR[o.side] }}>
        {info.get(o.pattern)?.name ?? o.pattern} · {date(o.end_t)}
      </span>
      <span className={tone(o.after)}>Next 10 days: {o.after === null ? "—" : `${o.after > 0 ? "went up" : o.after < 0 ? "went down" : "flat"} ${pct(o.after)}`}</span>
      {t ? (
        <>
          <span className="text-zinc-300">
            Entry ₹{t.entry.toFixed(2)} · SL ₹{t.stop?.toFixed(2)} · Target ₹{t.target?.toFixed(2)}
          </span>
          <span className={t.outcome === "target" ? "text-emerald-400" : t.outcome === "stop" ? "text-rose-400" : "text-sky-300"}>
            {OUTCOME_LABEL[t.outcome]}
            {t.outcome !== "open" ? ` on ${date(t.exit_t)}` : ""} · {pct(t.ret)} · {t.days} days
          </span>
        </>
      ) : (
        <span className="text-zinc-400">Trade not taken: {o.skipped ? SKIP_LABEL[o.skipped] : "no candle after it yet"}</span>
      )}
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
      const key = (s?: PatternStat) => (sort === "seen" ? (s?.seen ?? -1) : s?.trades ? (s.win_rate ?? -1) : -1);
      return key(stats.get(b.id)) - key(stats.get(a.id)) || a.name.localeCompare(b.name);
    });
  return (
    <aside className="rounded-3xl border border-zinc-800 bg-zinc-950/70 p-3 lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:overflow-hidden" aria-label="Pattern library">
      <div className="flex items-center justify-between px-1">
        <p className="text-sm font-semibold">Patterns</p>
        <span className="text-[11px] text-zinc-500">{loading ? "testing…" : `${patterns.length} patterns`}</span>
      </div>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a pattern" aria-label="Find a pattern" className="mt-2 w-full rounded-xl border border-zinc-800 bg-zinc-900/70 px-3 py-1.5 text-sm outline-none focus:border-emerald-500/60" />
      <div className="mt-2 flex gap-1 text-[11px]">
        {(["all", "bull", "bear", "neutral"] as SideFilter[]).map((s) => (
          <button key={s} type="button" aria-pressed={side === s} onClick={() => setSide(s)} className={`flex-1 rounded-lg px-2 py-1 font-medium ${side === s ? "bg-zinc-800 text-zinc-100" : "text-zinc-500 hover:text-zinc-300"}`}>
            {s === "all" ? "All" : SIDE_LABEL[s]}
          </button>
        ))}
      </div>
      <div className="mt-1 flex gap-1 text-[11px] text-zinc-500">
        <span className="px-1 py-1">Sort:</span>
        {(["seen", "win"] as Sort[]).map((s) => (
          <button key={s} type="button" aria-pressed={sort === s} onClick={() => setSort(s)} className={`rounded-lg px-2 py-1 ${sort === s ? "text-amber-300" : "hover:text-zinc-300"}`}>
            {s === "seen" ? "Most seen" : "Win rate"}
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
                className={`flex w-full items-center gap-3 rounded-2xl border px-2.5 py-2 text-left transition ${on ? "border-amber-400/50 bg-amber-500/10" : "border-transparent hover:border-zinc-700 hover:bg-zinc-900/60"} ${s ? "" : "opacity-55"}`}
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

function FocusCard({ p, s, r }: { p: PatternInfo; s: PatternStat | undefined; r: PatternResult }) {
  const win = s?.win_rate ?? 0;
  const notTaken = s ? Object.entries(s.not_taken) : [];
  const skippedN = notTaken.reduce((a, [, n]) => a + (n ?? 0), 0);
  return (
    <motion.section initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="rounded-3xl border border-amber-400/25 bg-zinc-950/80 p-5" aria-label={`${p.name} on ${r.symbol}`}>
      <div className="flex flex-wrap items-start gap-5">
        <div className="grid h-28 w-36 shrink-0 place-items-center rounded-2xl bg-zinc-900/80 ring-1 ring-zinc-800">
          <PatternGlyph shape={p.shape} size={84} label={`${p.name} structure`} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-bold">{p.name}</h2>
            <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: `${SIDE_COLOR[p.side]}22`, color: SIDE_COLOR[p.side] }}>
              {SIDE_LABEL[p.side]}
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
        <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Kpi label="Formed" value={`${s.seen}×`} sub={`in ${r.years} years`} />
          <Kpi label="Next 10 days" value={`${s.up_after} up · ${s.down_after} down`} cls={s.up_after >= s.down_after ? "text-emerald-400" : "text-rose-400"} />
          <Kpi label="Total trades" value={`${s.trades}`} sub={`${s.wins} win · ${s.losses} loss${s.open ? ` · ${s.open} still open` : ""}`} />
          <Kpi label="Win rate" value={s.win_rate === null ? "—" : `${s.win_rate}%`} cls={win >= 50 ? "text-emerald-400" : "text-rose-400"} sub={`${s.targets} target · ${s.stops} stop-loss`} />
          <Kpi label="Avg win" value={pct(s.avg_win)} cls="text-emerald-400" sub={`best ${pct(s.best)}`} />
          <Kpi label="Avg loss" value={pct(s.avg_loss)} cls="text-rose-400" sub={`worst ${pct(s.worst)}`} />
          <Kpi label="Avg per trade" value={pct(s.avg_ret)} cls={tone(s.avg_ret)} sub={s.avg_bars ? `held ${s.avg_bars} candles on average` : undefined} />
          <Kpi label="Not taken" value={`${skippedN}`} sub={notTaken.length ? notTaken.map(([k, n]) => `${n} ${SKIP_SHORT[k] ?? k}`).join(" · ") : "every one traded"} />
        </div>
      )}
    </motion.section>
  );
}

function BestCard({ r, info, onFocus }: { r: PatternResult; info: Map<string, PatternInfo>; onFocus: (id: string) => void }) {
  const best = ranked(r.stats).slice(0, 8);
  const seen = r.stats.reduce((a, s) => a + s.seen, 0);
  return (
    <motion.section initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="rounded-3xl border border-zinc-800 bg-zinc-950/70 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">What worked on {r.symbol}</h2>
        <p className="text-xs text-zinc-500">
          {seen} patterns in {r.years}Y · best win rate first (3+ closed trades)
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
                      {s.trades} trades · {s.wins} win / {s.losses} loss
                    </span>
                  </span>
                  <span className={`text-sm font-semibold tabular-nums ${(s.win_rate ?? 0) >= 50 ? "text-emerald-400" : "text-rose-400"}`}>{s.win_rate?.toFixed(0)}%</span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-zinc-400">Too few closed trades here to rank; try a longer history.</p>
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
        <h2 className="text-sm font-semibold">Every time it formed ({rows.length})</h2>
        <span className="text-[11px] text-zinc-500">Tap a row to see it on the chart</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[780px] text-sm">
          <thead className="text-[10px] uppercase tracking-wide text-zinc-500">
            <tr className="border-y border-zinc-800/80">
              <th className="px-4 py-2 text-left font-medium">Formed</th>
              <th className="px-2 py-2 text-left font-medium">Pattern</th>
              <th className="px-2 py-2 text-right font-medium">Next 10 days</th>
              <th className="px-2 py-2 text-left font-medium">Trade</th>
              <th className="px-2 py-2 text-right font-medium">Entry · SL · Target</th>
              <th className="px-2 py-2 text-right font-medium">Exit</th>
              <th className="px-4 py-2 text-right font-medium">Result</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((o) => {
              const t = o.trade;
              const on = picked === o;
              return (
                <tr key={`${o.pattern}-${o.end_t}`} onClick={() => onPick(o)} className={`cursor-pointer border-b border-zinc-900 ${on ? "bg-amber-500/10" : "hover:bg-zinc-900/60"}`}>
                  <td className="px-4 py-2 tabular-nums text-zinc-300">{date(o.end_t)}</td>
                  <td className="px-2 py-2">
                    <span className="flex items-center gap-1.5">
                      <span className="h-1.5 w-1.5 rounded-full" style={{ background: SIDE_COLOR[o.side] }} />
                      {info.get(o.pattern)?.name ?? o.pattern}
                    </span>
                  </td>
                  <td className={`px-2 py-2 text-right tabular-nums ${tone(o.after)}`}>{o.after === null ? "—" : `${o.after > 0 ? "▲" : o.after < 0 ? "▼" : ""} ${pct(o.after)}`}</td>
                  <td className="px-2 py-2 text-xs">
                    {t ? (
                      <span className="text-emerald-300">Taken</span>
                    ) : (
                      <span className="text-zinc-400" title={o.skipped ? SKIP_LABEL[o.skipped] : undefined}>
                        Not taken · {o.skipped ? SKIP_SHORT[o.skipped] : "too recent"}
                      </span>
                    )}
                  </td>
                  <td className="px-2 py-2 text-right text-xs tabular-nums text-zinc-400">{t ? `${t.entry.toFixed(2)} · ${t.stop?.toFixed(2)} · ${t.target?.toFixed(2)}` : "—"}</td>
                  <td className="px-2 py-2 text-right text-xs tabular-nums text-zinc-400">{t ? (t.outcome === "open" ? "open" : `${t.exit.toFixed(2)} · ${date(t.exit_t)}`) : "—"}</td>
                  <td className="px-4 py-2 text-right">
                    {t ? (
                      <span className={`rounded-full px-2 py-0.5 text-[11px] ${t.outcome === "target" ? "bg-emerald-500/15 text-emerald-300" : t.outcome === "stop" ? "bg-rose-500/15 text-rose-300" : "bg-sky-500/15 text-sky-300"}`}>
                        {OUTCOME_LABEL[t.outcome]} {pct(t.ret)}
                      </span>
                    ) : (
                      <span className="text-xs text-zinc-600">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rows.length > 25 && (
        <button type="button" onClick={() => setAll(!all)} className="w-full border-t border-zinc-800 py-2 text-xs text-emerald-300 hover:bg-zinc-900">
          {all ? "Show fewer" : `Show all ${rows.length}`}
        </button>
      )}
    </section>
  );
}
