"use client";

/** Candlestick patterns across the Nifty 500, one card per stock: its best pattern with the
 * last candles (pattern shaded), ✓ / ↗ / ◔ and dates (hover or tap to explain), and the other
 * patterns in a dropdown. `LivePatternsCard` is the home preview; `LivePatternsPage` lists the stocks on the
 * left and every pattern on the right to filter by. A card opens the stock in the Pattern Lab;
 * a pattern name opens it with that pattern. */

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState, type ReactNode } from "react";

import { Page, RequireLogin } from "@/components/auth/require-login";
import { Skeleton } from "@/components/common/price";
import { ChecksChip } from "@/components/patterns/checks-chip";
import { MiniCandles } from "@/components/patterns/mini-candles";
import { PatternGlyph } from "@/components/patterns/pattern-glyph";
import { StatusTip } from "@/components/patterns/status-tip";
import { useLiveWindow } from "@/hooks/live";
import { endpoints } from "@/lib/api";
import { activeFilters, NO_FILTER, tone, type ConfirmFilter, type Tone } from "@/lib/patterns/confirm";
import { groupLive, inPeriod, PERIODS, readPeriod, readUniverse, rowStatus, splitBest, STATUS_KEY, stocksPerPattern, UNIVERSE_KEY, UNIVERSES, type Period, type Side, type StatusKind, type StockGroup, type Universe } from "@/lib/patterns/group";
import { miniPlan } from "@/lib/patterns/mini";
import type { CheckLimits, LiveRow, MiniBar, PatternInfo } from "@/lib/patterns/types";
import { SIDE_COLOR, SIDE_LABEL, type StateFilter } from "@/lib/patterns/view";

const STATE_VALUES: StateFilter[] = ["all", "forming", "confirmed"];
const SIDE_VALUES: Side[] = ["all", "bull", "bear"];

/** `/patterns` link that keeps the card's filters. */
export function patternsHref(state: StateFilter, side: Side, universe: Universe = "n500", period: Period = "all"): string {
  const q = new URLSearchParams();
  if (period !== "all") q.set("when", period);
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
          className={`whitespace-nowrap rounded-full border px-3 py-1 text-xs transition ${value === v ? "border-sky-500 bg-sky-600 text-white" : "border-zinc-700 text-zinc-300 hover:border-zinc-500"}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

function UniversePick({ value, onChange }: { value: Universe; onChange: (u: Universe) => void }) {
  // a native select is as wide as its longest option; show only the picked name ("Large cap")
  // and lay the real select over it, so the box fits its text and the list keeps full names
  const label = (UNIVERSES.find(([v]) => v === value)?.[1] ?? "").split(" (")[0];
  return (
    <span className="relative inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-zinc-700 bg-zinc-950 py-1 pl-3 pr-2.5 text-xs text-zinc-200 focus-within:border-sky-500 hover:border-zinc-500">
      {label}
      <svg aria-hidden viewBox="0 0 10 6" className="h-1.5 w-2.5 text-zinc-400">
        <path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <select aria-label="Stock list" value={value} onChange={(e) => onChange(readUniverse(e.target.value))} className="absolute inset-0 h-full w-full cursor-pointer opacity-0">
        {UNIVERSES.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </span>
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

const MINS: [string, string][] = [
  ["0", "Any"],
  ["3", "3+"],
  ["4", "4+"],
  ["5", "5+"],
];
const VOLUMES: [string, string][] = [
  ["0", "Any"],
  ["1.5", "1.5×"],
  ["2", "2×"],
  ["3", "3×"],
];
const DELIVERIES: [string, string][] = [
  ["0", "Any"],
  ["1.5", "1.5× usual"],
  ["2", "2× usual"],
];

function Toggle({ on, onChange, children }: { on: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={() => onChange(!on)} className={`whitespace-nowrap rounded-full border px-3 py-1 text-xs transition ${on ? "border-sky-500 bg-sky-500/15 text-sky-200" : "border-dashed border-zinc-700 text-zinc-400 hover:border-zinc-500"}`}>
      {children}
    </button>
  );
}

/** The confirmation filters, opened from "⚙ Filters". */
function ConfirmPanel({ cf, setCf }: { cf: ConfirmFilter; setCf: (f: ConfirmFilter) => void }) {
  const row = "flex flex-wrap items-center gap-x-3 gap-y-1.5";
  const label = "w-32 text-[11px] text-zinc-500";
  return (
    <div className="grid gap-2 rounded-2xl border border-zinc-800 bg-zinc-950/80 px-3 py-2.5" aria-label="Confirmation filters">
      <div className={row}>
        <span className={label}>Min confirmations</span>
        <Chips label="Min confirmations" value={String(cf.min)} options={MINS} onChange={(v) => setCf({ ...cf, min: Number(v) })} />
      </div>
      <div className={row}>
        <span className={label}>Volume ≥</span>
        <Chips label="Volume at least" value={String(cf.volume)} options={VOLUMES} onChange={(v) => setCf({ ...cf, volume: Number(v) })} />
      </div>
      <div className={row}>
        <span className={label}>Delivery ≥</span>
        <Chips label="Delivery at least" value={String(cf.delivery)} options={DELIVERIES} onChange={(v) => setCf({ ...cf, delivery: Number(v) })} />
      </div>
      <div className={row}>
        <span className={label}>Only</span>
        <div className="flex flex-wrap gap-1.5">
          <Toggle on={cf.top} onChange={(top) => setCf({ ...cf, top })}>
            ★ Top patterns
          </Toggle>
          <Toggle on={cf.trend} onChange={(trend) => setCf({ ...cf, trend })}>
            With trend
          </Toggle>
          <Toggle on={cf.level} onChange={(level) => setCf({ ...cf, level })}>
            At support / resistance
          </Toggle>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-zinc-800 pt-2 text-[11px] text-zinc-500">
        <button type="button" onClick={() => setCf(NO_FILTER)} className="font-medium text-sky-300 hover:underline">
          Clear filters
        </button>
        <span>A stock shows when any of its patterns passes. Forming patterns are checked after the close. ★ Top: the patterns that made money on that stock over its whole history (weekly check).</span>
      </div>
    </div>
  );
}

function Filters({ period, state, side, universe, cf, setPeriod, setState, setSide, setUniverse, setCf }: { period: Period; state: StateFilter; side: Side; universe: Universe; cf: ConfirmFilter; setPeriod: (v: Period) => void; setState: (v: StateFilter) => void; setSide: (v: Side) => void; setUniverse: (v: Universe) => void; setCf: (f: ConfirmFilter) => void }) {
  const [open, setOpen] = useState(false);
  const n = activeFilters(cf);
  return (
    <div className="space-y-2">
      <div className="-mx-1 flex items-center gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <Chips label="When the pattern formed" value={period} options={PERIODS} onChange={setPeriod} />
        <span aria-hidden className="h-5 w-px shrink-0 bg-zinc-800" />
        <Chips label="Pattern state" value={state} options={STATES} onChange={setState} />
        <span aria-hidden className="h-5 w-px shrink-0 bg-zinc-800" />
        <Chips label="Pattern side" value={side} options={SIDES} onChange={setSide} />
        <span aria-hidden className="h-5 w-px shrink-0 bg-zinc-800" />
        <UniversePick value={universe} onChange={setUniverse} />
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1 text-xs transition ${open ? "border-sky-500 text-sky-200" : "border-zinc-700 text-zinc-300 hover:border-zinc-500"}`}
        >
          ⚙ Filters
          {n > 0 && <span className="rounded-full bg-sky-600 px-1.5 text-[10px] font-semibold text-white">{n}</span>}
        </button>
      </div>
      {open && <ConfirmPanel cf={cf} setCf={setCf} />}
    </div>
  );
}

const LEAN_STYLE: Record<StockGroup["lean"]["side"], string> = {
  bull: "bg-emerald-500/15 text-emerald-400",
  bear: "bg-rose-500/15 text-rose-400",
  neutral: "bg-zinc-500/15 text-zinc-300",
  mixed: "bg-rose-500/10 text-rose-300",
};
const STATUS_STYLE: Record<StatusKind, string> = { confirmed: "text-zinc-400", broke: "text-amber-300", forming: "text-sky-300" };
const ICON_STYLE: Record<StatusKind, string> = { confirmed: "text-emerald-400", broke: "text-amber-300", forming: "text-sky-300" };

function Lean({ lean }: { lean: StockGroup["lean"] }) {
  const text = lean.side === "mixed" ? "Mixed" : `${SIDE_LABEL[lean.side]}${lean.n > 1 ? ` ×${lean.n}` : ""}`;
  return <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${LEAN_STYLE[lean.side]}`}>{text}</span>;
}

/** The key at the top: what ✓ / ↗ / ◔ mean (hover or tap). */
function StatusKey({ forming }: { forming: boolean }) {
  return (
    <div className="flex flex-wrap gap-1.5" aria-label="Status key">
      {STATUS_KEY.filter(([k]) => forming || k !== "forming").map(([k, label, tip]) => (
        <StatusTip
          key={k}
          aria={`${label.slice(2)}: what it means`}
          title={<span className={ICON_STYLE[k]}>{label}</span>}
          tip={tip}
          label={
            <>
              <span className={ICON_STYLE[k]}>{label.slice(0, 1)}</span> {label.slice(2)} <span className="text-[10px] opacity-60">ⓘ</span>
            </>
          }
          className={`rounded-full border border-dashed border-zinc-700 px-2.5 py-0.5 text-[11px] hover:no-underline ${k === "broke" ? "text-amber-300" : "text-zinc-400"}`}
        />
      ))}
    </div>
  );
}

const WORD: Record<StatusKind, string> = { confirmed: "Confirmed", broke: "Broke out", forming: "Forming" };
const BAR: Record<Tone, string> = { hi: "bg-emerald-400", mid: "bg-amber-400", lo: "bg-zinc-500" };

/** ✓ / ↗ / ◔ with a word and the dates; tap or hover explains it. */
function Status({ r, className = "" }: { r: LiveRow; className?: string }) {
  const st = rowStatus(r);
  return (
    <StatusTip
      aria={`${st.text}: what it means`}
      title={<span className={ICON_STYLE[st.kind]}>{STATUS_KEY.find(([k]) => k === st.kind)?.[1]}</span>}
      tip={st.tip}
      label={
        <>
          <span className={ICON_STYLE[st.kind]}>{st.text.slice(0, 1)}</span> {WORD[st.kind]} · {st.text.slice(2)}
        </>
      }
      className={`block text-left ${STATUS_STYLE[st.kind]} ${className}`}
    />
  );
}

function Star({ r, symbol }: { r: LiveRow; symbol: string }) {
  if (!r.edge?.rank) return null;
  return (
    <StatusTip
      aria={`${symbol}'s top pattern #${r.edge.rank}: its record`}
      title={<span className="text-amber-300">★ Top #{r.edge.rank} for {symbol}</span>}
      tip={`On ${symbol} this pattern made ${r.edge.avg > 0 ? "+" : ""}${r.edge.avg.toFixed(2)}% per trade after charges over ${r.edge.trades} trades (${r.edge.win_rate.toFixed(0)}% won), with the B1 rule: buy above the pattern's high, SL under its low, target 2R.`}
      label={<>★{r.edge.rank}</>}
      className="shrink-0 rounded-full bg-amber-400/15 px-1.5 text-[10.5px] font-semibold text-amber-300"
    />
  );
}

/** How many of the 7 checks passed, as 7 small bars. */
function Bars({ n, tall }: { n: number; tall?: boolean }) {
  const on = BAR[tone(n)];
  return (
    <span aria-hidden className="flex shrink-0 gap-0.5">
      {Array.from({ length: 7 }, (_, i) => (
        <i key={i} className={`rounded-[1px] ${tall ? "h-2.5 w-1" : "h-[5px] w-2"} ${i < n ? on : "bg-zinc-700"}`} />
      ))}
    </span>
  );
}

function Chip({ r, limits }: { r: LiveRow; limits?: CheckLimits }) {
  return (
    <ChecksChip
      checks={r.checks}
      side={r.side}
      name={r.pattern_name}
      formed={day(r.formed ?? r.day)}
      brokeOut={r.state === "triggered" ? day(r.day) : undefined}
      live={r.state === "forming" || r.state === "formed"}
      limits={limits}
    />
  );
}

function PatternLink({ symbol, r, className }: { symbol: string; r: LiveRow; className: string }) {
  return (
    <Link href={lab(symbol, r.pattern)} aria-label={`${symbol} ${r.pattern_name} in the Pattern Lab`} className={`pointer-events-auto relative truncate hover:text-sky-300 hover:underline ${className}`}>
      {r.pattern_name}
    </Link>
  );
}

/** One stock: its best pattern in a box with the chart, the others in a dropdown so every card
 * has the same shape. */
function StockCard({ g, info, bars, limits }: { g: StockGroup; info: Map<string, PatternInfo>; bars: MiniBar[]; limits?: CheckLimits }) {
  const [open, setOpen] = useState(false);
  const { best, rest } = splitBest(g.rows);
  const plan = miniPlan(bars, [best], (p) => info.get(p)?.bars ?? 1);
  const broke = best.state === "triggered";
  const top = Math.max(-1, ...rest.map((r) => r.checks?.n ?? -1));
  return (
    <li className="relative min-w-0 rounded-2xl border border-zinc-800 bg-zinc-900/40 p-3 transition-colors hover:border-sky-900">
      <Link href={lab(g.symbol)} aria-label={`${g.symbol}: all patterns in the Pattern Lab`} className="absolute inset-0 rounded-2xl" />
      <div className="pointer-events-none relative">
        <div className="flex min-w-0 items-center gap-2 px-0.5 pb-2.5">
          <span className="text-[15px] font-bold">{g.symbol}</span>
          <span className="min-w-0 flex-1 truncate text-xs text-zinc-500">{g.name}</span>
          <Lean lean={g.lean} />
        </div>
        <div className={`flex items-center gap-3 rounded-xl border p-2.5 ${broke ? "border-amber-400/35 bg-amber-400/[0.06]" : "border-zinc-800 bg-zinc-900/60"}`}>
          <span className="shrink-0 rounded-lg bg-zinc-950 p-1">
            <MiniCandles plan={plan} />
          </span>
          <div className="grid min-w-0 flex-1 gap-1">
            <span className="flex min-w-0 items-center gap-1.5">
              <PatternLink symbol={g.symbol} r={best} className="text-[15px] font-semibold" />
              <Star r={best} symbol={g.symbol} />
            </span>
            <Status r={best} className="text-xs" />
            {best.tf === "1w" ? (
              <span className="text-[11.5px] text-zinc-500">Weekly candles</span>
            ) : (
              <span className="flex items-center gap-1.5 text-[11.5px] text-zinc-500">
                Checks <Bars n={best.checks?.n ?? 0} />
                <Chip r={best} limits={limits} />
              </span>
            )}
          </div>
        </div>
        {rest.length > 0 && (
          <>
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
              className="pointer-events-auto relative mt-2.5 flex min-h-11 w-full items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950/70 px-3 text-[13px] font-medium text-zinc-300 transition hover:border-zinc-600"
            >
              <span aria-hidden className="flex gap-[3px]">
                {rest.slice(0, 5).map((r) => (
                  <i key={`${r.pattern}-${r.day}`} className="h-[7px] w-[7px] rounded-full" style={{ background: SIDE_COLOR[r.side] }} />
                ))}
              </span>
              <span className="flex-1 text-left">{open ? "Hide patterns" : `${rest.length} more pattern${rest.length === 1 ? "" : "s"}`}</span>
              {top >= 0 && <span className="text-[11.5px] text-zinc-500">Best {top}/7</span>}
              <svg aria-hidden viewBox="0 0 12 8" className={`h-2 w-3 text-zinc-400 transition-transform ${open ? "rotate-180" : ""}`}>
                <path d="M1 1.5l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            {open && (
              <div className="mt-1 px-0.5">
                {rest.map((r) => (
                  <div key={`${r.pattern}-${r.day}`} className="flex min-h-[46px] items-center gap-2.5 border-b border-zinc-800/70 last:border-0">
                    <span className="h-[7px] w-[7px] shrink-0 rounded-full" style={{ background: SIDE_COLOR[r.side] }} aria-label={SIDE_LABEL[r.side]} />
                    <div className="min-w-0 flex-1">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <PatternLink symbol={g.symbol} r={r} className="text-[13.5px] font-medium" />
                        <Star r={r} symbol={g.symbol} />
                      </span>
                      <Status r={r} className="text-[11.5px]" />
                    </div>
                    {r.tf !== "1w" && (
                      <>
                        <Bars n={r.checks?.n ?? 0} tall />
                        <Chip r={r} limits={limits} />
                      </>
                    )}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </li>
  );
}

function WatchNote({ universe, outside }: { universe: Universe; outside?: number }) {
  if (universe !== "wl" || !outside) return null;
  return (
    <p className="px-3 pt-2 text-xs text-zinc-500">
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
  const [cf, setCf] = useState<ConfirmFilter>(NO_FILTER);
  const [period, setPeriod] = useState<Period>("all");
  const groups = groupLive(inPeriod(rows.data?.rows ?? [], period, rows.data?.days[0]), state, side, universe, null, cf);
  const forming = !!rows.data?.rows.some((r) => r.state === "forming");
  const mini = (period === "weekly" ? rows.data?.mini_week : rows.data?.mini) ?? {};
  return (
    <section aria-label="Candlestick patterns">
      <div className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
          <div>
            <h2 className="text-xl font-semibold">Candlestick patterns</h2>
            <p className="text-sm text-zinc-500">Today&apos;s candle and the last 3 sessions</p>
          </div>
          <StatusKey forming={forming} />
        </div>
        <Filters
          period={period}
          setPeriod={setPeriod}
          state={state}
          side={side}
          universe={universe}
          cf={cf}
          setCf={setCf}
          setState={setState}
          setSide={setSide}
          setUniverse={(u) => {
            setUniverse(u);
            remember(u);
          }}
        />
      </div>
      <div className="mt-3 space-y-2.5">
        <WatchNote universe={universe} outside={rows.data?.watch_outside} />
        {rows.isLoading && <Skeleton className="h-40" />}
        {rows.error && <p className="text-sm text-amber-300">{(rows.error as Error).message}</p>}
        {!rows.isLoading && !rows.error && groups.length === 0 && <p className="rounded-2xl border border-zinc-800 p-6 text-center text-sm text-zinc-500">No patterns here right now.</p>}
        <ul className="grid grid-cols-1 gap-2.5 md:grid-cols-2" aria-label="Stocks">
          {groups.slice(0, 6).map((g) => (
            <StockCard key={g.symbol} g={g} info={info} bars={mini[g.symbol] ?? []} limits={rows.data?.limits} />
          ))}
        </ul>
        <Link href={patternsHref(state, side, universe, period)} className="block rounded-2xl border border-zinc-800 px-4 py-2.5 text-center text-sm font-medium text-sky-300 hover:bg-zinc-900/60">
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
  const urlPeriod = readPeriod(params.get("when"));
  const urlUniverse = urlList ? readUniverse(urlList) : null;
  const [state, setState] = useState<StateFilter>(urlState);
  const [side, setSide] = useState<Side>(urlSide);
  const [universe, setUniverse] = useState<Universe>(() => urlUniverse ?? storedUniverse());
  const [pattern, setPattern] = useState<string | null>(null);
  const [cf, setCf] = useState<ConfirmFilter>(NO_FILTER);
  const [period, setPeriod] = useState<Period>(urlPeriod);
  // kept alive between visits (cacheComponents): a new "See all" link brings new filters
  const urlKey = `${urlState}|${urlSide}|${urlList ?? ""}|${urlPeriod}`;
  const [seenUrl, setSeenUrl] = useState(urlKey);
  if (urlKey !== seenUrl) {
    setSeenUrl(urlKey);
    setState(urlState);
    setSide(urlSide);
    if (urlUniverse) setUniverse(urlUniverse);
    setPeriod(urlPeriod);
    setPattern(null);
  }
  useEffect(() => {
    try {
      const want = patternsHref(state, side, universe, period);
      if (window.location.pathname + window.location.search !== want) window.history.replaceState(null, "", want);
    } catch {
      // URL not updated; the filters still work.
    }
  }, [state, side, universe, period]);

  const all = useMemo(() => inPeriod(rows.data?.rows ?? [], period, rows.data?.days[0]), [rows.data, period]);
  const groups = groupLive(all, state, side, universe, pattern, cf);
  const counts = useMemo(() => stocksPerPattern(groupLive(all, state, side, universe, null, cf)), [all, state, side, universe, cf]);
  const patterns = (cat.data ?? []).filter((p) => side === "all" || p.side === side).sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0) || a.name.localeCompare(b.name));
  const picked = pattern ? info.get(pattern) : undefined;
  const forming = all.some((r) => r.state === "forming");
  const mini = (period === "weekly" ? rows.data?.mini_week : rows.data?.mini) ?? {};

  return (
    <Page>
      <div className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Candlestick patterns</h1>
            <p className="mt-1 text-sm text-zinc-500">
              {rows.data?.market_open ? "Today's candle is live (forming)" : "Market closed"}
              {rows.data?.days.length ? ` · sessions: ${rows.data.days.map(day).join(", ")}` : ""}
            </p>
          </div>
          <StatusKey forming={forming} />
        </div>
        <Filters
          period={period}
          setPeriod={setPeriod}
          state={state}
          side={side}
          universe={universe}
          cf={cf}
          setCf={setCf}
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
          <ul className="grid max-h-[75vh] gap-2.5 overflow-y-auto p-3 xl:grid-cols-2" aria-label="Stocks">
            {groups.map((g) => (
              <StockCard key={g.symbol} g={g} info={info} bars={mini[g.symbol] ?? []} limits={rows.data?.limits} />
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
      <p className="mt-3 text-xs text-zinc-500">Tap a stock to open it in the Pattern Lab, or a pattern name to open it with that pattern and see how its 4 ways to trade (A1, A2, B1, B2) did there. Forming patterns use the live price and can change until the close.</p>
    </Page>
  );
}
