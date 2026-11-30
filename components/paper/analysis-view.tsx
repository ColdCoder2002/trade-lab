"use client";

/** Portfolio analysis of delivery paper holdings (Groww style): value vs invested, XIRR vs NIFTY 50,
 * market cap, sectors, asset allocation and tax loss harvesting. */

import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useMemo, useRef, useState } from "react";

import { Card, Page, RequireLogin } from "@/components/auth/require-login";
import { Skeleton } from "@/components/common/price";
import { btnDanger, btnSolid, chip, pctText as pctSigned, tone } from "@/components/paper/ink";
import { useTheme } from "@/components/layout/theme";
import { EyeIcon } from "@/components/paper/holdings";
import { useTicket } from "@/components/paper/ticket-provider";
import { MASK, useHideAmounts } from "@/components/paper/use-hide";
import { endpoints } from "@/lib/api";
import { rupees } from "@/lib/format";
import { arcs, chartPoints, nearest, plot, RANGES, verdict, type RangeId } from "@/lib/paper/analysis";
import type { Analysis, Group } from "@/lib/paper/types";

// Categorical slots from the validated reference palette, in fixed order (light / dark steps).
// Ink shades from the logo: darkest first on light, lightest first on dark.
const SERIES = {
  light: ["#141412", "#4a4842", "#77746b", "#9f9b90", "#c5c1b5", "#e2dfd6"],
  dark: ["#f2f0ea", "#cfcabd", "#a6a295", "#7e7a70", "#58564f", "#3a3934"],
};

function useSeries(): string[] {
  const { theme } = useTheme();
  return theme === "light" ? SERIES.light : SERIES.dark;
}

const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const pctText = (v: string | null) => (v === null ? "—" : `${Number(v) >= 0 ? "+" : ""}${Number(v).toFixed(2)}%`);

export function AnalysisPage() {
  return (
    <RequireLogin>
      <AnalysisView />
    </RequireLogin>
  );
}

function AnalysisView() {
  const q = useQuery({ queryKey: ["paper-analysis"], queryFn: endpoints.paperAnalysis, staleTime: 10 * 60_000 });
  const [hidden, setHidden] = useHideAmounts();
  const a = q.data;
  const amt = (v: string, signed = false) => (hidden ? MASK : rupees(v, signed));
  return (
    <Page>
      <div className="ink-page font-plex text-ink-text">
      <div className="flex items-center gap-2">
        <Link href="/paper" aria-label="Back to paper trading" className="grid h-10 w-10 shrink-0 place-items-center rounded-md text-ink-dim hover:bg-ink-raised">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
            <path d="M19 12H5M11 6l-6 6 6 6" />
          </svg>
        </Link>
        <h1 className="min-w-0 flex-1 text-xl font-semibold tracking-tight md:text-[28px]">Holdings analysis</h1>
        {a?.as_of && <span className="font-num text-xs text-ink-muted">as of {day(a.as_of)}</span>}
      </div>

      {q.error && <p className="mt-10 text-center text-sm text-ink-down">{(q.error as Error).message}</p>}
      {!a && !q.error && <Skeleton className="mt-6 h-72" />}
      {a && !a.as_of && (
        <Card className="mt-6 py-12 text-center">
          <p className="font-medium">Nothing to analyse yet</p>
          <p className="mx-auto mt-1 max-w-sm text-sm text-ink-muted">Starts the day after your first delivery buy.</p>
          <Link href="/paper" className={`${btnSolid} mt-4`}>
            Back to paper trading
          </Link>
        </Card>
      )}
      {a?.as_of && (
        <div className="mt-5 flex flex-col gap-4 lg:gap-5">
          <ValueCard a={a} amt={amt} hidden={hidden} onHide={() => setHidden(!hidden)} />
          {/* two independent columns on desktop, so a short card never leaves a gap beside a tall one */}
          <div className="grid items-start gap-4 lg:grid-cols-2 lg:gap-5">
            <div className="flex min-w-0 flex-col gap-4 lg:gap-5">
              <SplitCard a={a} />
              <Split title="Market cap" groups={a.market_cap} amt={amt} hidden={hidden} kind="bar" />
              <HarvestCard a={a} amt={amt} />
            </div>
            <div className="flex min-w-0 flex-col gap-4 lg:gap-5">
              <Performers a={a} amt={amt} hidden={hidden} />
              <Split title="Sector allocation" groups={a.sectors} amt={amt} hidden={hidden} kind="donut" />
              <XirrCard a={a} />
            </div>
          </div>
        </div>
      )}
      </div>
    </Page>
  );
}

function ValueCard({ a, amt, hidden, onHide }: { a: Analysis; amt: (v: string, s?: boolean) => string; hidden: boolean; onHide: () => void }) {
  const [range, setRange] = useState<RangeId>("1Y");
  const [hover, setHover] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const series = useSeries();
  const pts = useMemo(() => chartPoints(a.points, a.intraday, range), [a.points, a.intraday, range]);
  const W = 600;
  const H = 220;
  const p = useMemo(() => plot(pts, W, H), [pts]);
  const hp = hover !== null && pts[hover] ? pts[hover] : null;
  return (
    <motion.section initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="rounded-[10px] border border-ink-line bg-ink-surface p-5 lg:col-span-2" aria-label="Current vs invested">
      <div className="grid grid-cols-2 items-start gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm text-ink-muted">
            Current <span className="h-2.5 w-2.5 rounded-sm" style={{ background: series[0] }} />
          </p>
          <p className="mt-1 truncate font-num text-lg font-semibold tabular-nums sm:text-2xl md:text-3xl" aria-label="Current value">
            {amt(hp ? hp.value : a.value)}
          </p>
          {!hp && (
            <p className={`mt-1 font-num text-xs tabular-nums sm:text-sm ${hidden ? "text-ink-muted" : tone(a.pnl)}`}>
              {amt(a.pnl, true)} ({pctText(a.pnl_pct)})
            </p>
          )}
          {hp && <p className="mt-1 text-sm text-ink-muted">{hp.label}</p>}
        </div>
        <div className="min-w-0 text-right">
          <p className="flex items-center justify-end gap-2 text-sm text-ink-muted">
            <span className="h-2.5 w-2.5 rounded-sm bg-ink-muted" /> Invested
            <button type="button" onClick={onHide} aria-label={hidden ? "Show amounts" : "Hide amounts"} aria-pressed={hidden} className="-my-2 -mr-2 ml-1 grid h-9 w-9 place-items-center rounded-full text-ink-dim hover:bg-ink-raised">
              <EyeIcon off={hidden} />
            </button>
          </p>
          <p className="mt-1 truncate font-num text-lg font-semibold tabular-nums sm:text-2xl md:text-3xl">{amt(hp ? hp.invested : a.invested)}</p>
        </div>
      </div>

      <div className="relative mt-6">
        {p ? (
          <svg
            ref={svg}
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            className="h-56 w-full touch-none"
            role="img"
            aria-label={`Current value and invested amount, ${range}`}
            onPointerMove={(e) => {
              const r = svg.current?.getBoundingClientRect();
              if (r) setHover(nearest(p.xs, ((e.clientX - r.left) / r.width) * W));
            }}
            onPointerLeave={() => setHover(null)}
          >
            <path d={p.invested} fill="none" className="stroke-ink-muted" strokeWidth="2" strokeDasharray="5 5" vectorEffect="non-scaling-stroke" />
            <path d={p.value} fill="none" stroke={series[0]} strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            {hover !== null && (
              <>
                <line x1={p.xs[hover]} x2={p.xs[hover]} y1="0" y2={H} className="stroke-ink-bar" strokeWidth="1" vectorEffect="non-scaling-stroke" />
              </>
            )}
          </svg>
        ) : (
          <p className="grid h-56 place-items-center px-6 text-center text-sm text-ink-muted">
            {range === "1D" || range === "1W" ? "No intraday data yet." : "Fills in day by day."}
          </p>
        )}
        {p && hover !== null && (
          <span
            className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-ink-bg"
            style={{ left: `${(p.xs[hover] / W) * 100}%`, top: `${(p.yValue[hover] / H) * 100}%`, background: series[0] }}
          />
        )}
      </div>

      <div className="-mx-1 mt-4 flex justify-between gap-0.5 overflow-x-auto px-1" role="tablist" aria-label="Range">
        {RANGES.map((r) => (
          <button
            key={r}
            type="button"
            role="tab"
            aria-selected={range === r}
            onClick={() => setRange(r)}
            className={`min-w-10 rounded-md px-2.5 py-2 text-sm font-medium sm:min-w-12 sm:px-3 ${range === r ? "border border-ink-text text-ink-text" : "border border-transparent text-ink-muted hover:text-ink-text"}`}
          >
            {r}
          </button>
        ))}
      </div>
    </motion.section>
  );
}

function XirrCard({ a }: { a: Analysis }) {
  const [info, setInfo] = useState(false);
  const v = verdict(a.portfolio, a.nifty);
  const useX = a.portfolio.xirr !== null && a.nifty.xirr !== null;
  return (
    <motion.section initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }} className="overflow-hidden rounded-[10px] border border-ink-line bg-ink-surface" aria-label="XIRR">
      <div className="flex items-center justify-between border-b border-ink-line px-5 py-4">
        <h2 className="text-lg font-semibold">{useX ? "XIRR" : "Returns so far"}</h2>
        <button type="button" onClick={() => setInfo((x) => !x)} aria-expanded={info} aria-label="What is this?" className="grid h-7 w-7 place-items-center rounded-full border border-ink-line text-xs text-ink-muted hover:text-white">
          i
        </button>
      </div>
      <div className="px-5 py-4">
        {v && <p className="text-sm text-ink-dim">{v.text}</p>}
        <div className="mt-3 flex justify-between">
          <div>
            <p className="text-sm text-ink-muted">Portfolio {useX ? "XIRR" : "return"}</p>
            <p className={`mt-1 text-2xl font-semibold font-num tabular-nums ${tone(useX ? a.portfolio.xirr! : (a.portfolio.absolute ?? "0"))}`}>{pctText(useX ? a.portfolio.xirr : a.portfolio.absolute)}</p>
          </div>
          <div className="text-right">
            <p className="text-sm text-ink-muted">NIFTY 50</p>
            <p className={`mt-1 text-2xl font-semibold font-num tabular-nums ${tone(useX ? a.nifty.xirr! : (a.nifty.absolute ?? "0"))}`}>{pctText(useX ? a.nifty.xirr : a.nifty.absolute)}</p>
          </div>
        </div>
      </div>
      {info && (
        <p className="border-t border-ink-line px-5 py-3 text-sm text-ink-muted">
          {`Yearly return counting every buy, sell and its date; NIFTY 50 gets the same money on the same days.${useX ? "" : ` Shown after 30 days (now ${a.days}).`}`}
        </p>
      )}
    </motion.section>
  );
}

function Split({ title, groups, amt, hidden, kind }: { title: string; groups: Group[]; amt: (v: string) => string; hidden: boolean; kind: "bar" | "donut" | "half" }) {
  const series = useSeries();
  const [active, setActive] = useState<number | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const values = groups.map((g) => Number(g.value));
  const color = (i: number) => (title === "Asset allocation" && groups[i].name === "Cash" ? "var(--ink-warn)" : series[i % series.length]);
  return (
    <motion.section initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="rounded-[10px] border border-ink-line bg-ink-surface p-5" aria-label={title}>
      <h2 className="text-lg font-semibold">{title}</h2>
      {kind === "bar" && (
        <div className="mt-5 flex h-11 gap-0.5 overflow-hidden rounded-lg" role="img" aria-label={groups.map((g) => `${g.name} ${g.pct}%`).join(", ")}>
          {groups.map((g, i) => (
            <span
              key={g.name}
              onPointerEnter={() => setActive(i)}
              onPointerLeave={() => setActive(null)}
              title={`${g.name}: ${g.pct}%`}
              className={`h-full transition-opacity ${active !== null && active !== i ? "opacity-40" : ""}`}
              style={{ width: `${Math.max(Number(g.pct), 1)}%`, background: color(i) }}
            />
          ))}
        </div>
      )}
      {kind !== "bar" && <Donut values={values} colors={groups.map((_, i) => color(i))} half={kind === "half"} active={active} setActive={setActive} label={groups.map((g) => `${g.name} ${g.pct}%`).join(", ")} />}
      <div className="mt-5 flex justify-between text-sm text-ink-muted">
        <span>{title === "Sector allocation" ? "Sector" : title === "Market cap" ? "Market cap" : "Assets"}</span>
        <span>Current (invested)</span>
      </div>
      <ul className="mt-2 divide-y divide-ink-soft">
        {groups.map((g, i) => {
          const pnl = String(Number(g.value) - Number(g.invested));
          const canOpen = g.items.length > 0;
          const isOpen = open === g.name;
          return (
            <li key={g.name} onPointerEnter={() => setActive(i)} onPointerLeave={() => setActive(null)} className={`transition-opacity ${active !== null && active !== i ? "opacity-50" : ""}`}>
              <button
                type="button"
                disabled={!canOpen}
                onClick={() => setOpen(isOpen ? null : g.name)}
                aria-expanded={canOpen ? isOpen : undefined}
                className="flex w-full items-center gap-3 py-3 text-left enabled:cursor-pointer"
              >
                <span className="h-9 w-1 shrink-0 rounded-full" style={{ background: color(i) }} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 text-sm">
                    <span className="truncate">{g.name}</span>
                    {canOpen && (
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden className={`shrink-0 text-ink-muted transition-transform ${isOpen ? "rotate-180" : ""}`}>
                        <path d="m6 9 6 6 6-6" />
                      </svg>
                    )}
                  </span>
                  <span className="text-sm text-ink-muted">
                    {g.name === "Cash" ? "" : `${g.stocks} stock${g.stocks === 1 ? "" : "s"} · `}
                    {Number(g.pct).toFixed(2)}%
                  </span>
                </span>
                <span className="text-right font-num tabular-nums">
                  <span className={`block text-sm ${hidden || g.name === "Cash" ? "" : tone(pnl)}`}>{amt(g.value)}</span>
                  {g.name !== "Cash" && <span className="text-sm text-ink-muted">({amt(g.invested)})</span>}
                </span>
              </button>
              <AnimatePresence initial={false}>
                {isOpen && (
                  <motion.ul
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    className="ml-4 overflow-hidden border-l border-ink-line pl-3"
                    aria-label={`${g.name} stocks`}
                  >
                    {g.items.map((st) => {
                      const sp = String(Number(st.value) - Number(st.invested));
                      return (
                        <li key={st.symbol}>
                          <Link href={`/stock/${st.symbol}`} className="flex items-center gap-3 rounded-lg px-2 py-2.5 hover:bg-ink-raised">
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm">{st.name || st.symbol}</span>
                              <span className="text-xs text-ink-muted">
                                {st.qty} share{st.qty === 1 ? "" : "s"} · {Number(st.pct).toFixed(2)}%
                              </span>
                            </span>
                            <span className="text-right text-sm font-num tabular-nums">
                              <span className={`block ${hidden ? "" : tone(sp)}`}>{amt(st.value)}</span>
                              <span className="text-xs text-ink-muted">({amt(st.invested)})</span>
                            </span>
                          </Link>
                        </li>
                      );
                    })}
                  </motion.ul>
                )}
              </AnimatePresence>
            </li>
          );
        })}
      </ul>
    </motion.section>
  );
}

function Donut({ values, colors, half, active, setActive, label, className }: { values: number[]; colors: string[]; half: boolean; active: number | null; setActive: (i: number | null) => void; label: string; className?: string }) {
  const r = 100;
  const paths = half ? arcs(values, r, 72, 1.5, 180, -90) : arcs(values, r, 66);
  return (
    <svg viewBox={half ? "0 0 200 104" : "0 0 200 200"} className={className ?? `mx-auto mt-5 block ${half ? "w-56" : "w-48"}`} role="img" aria-label={label}>
      {paths.map((d, i) =>
        d ? (
          <path
            key={i}
            d={d}
            fill={colors[i]}
            onPointerEnter={() => setActive(i)}
            onPointerLeave={() => setActive(null)}
            className={`transition-opacity ${active !== null && active !== i ? "opacity-40" : ""}`}
          />
        ) : null,
      )}
    </svg>
  );
}

function HarvestCard({ a, amt }: { a: Analysis; amt: (v: string, s?: boolean) => string }) {
  const ticket = useTicket();
  return (
    <motion.section initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="rounded-[10px] border border-ink-line bg-ink-surface p-5" aria-label="Tax loss harvesting">
      <h2 className="text-lg font-semibold">Tax loss harvesting</h2>
      <p className="mt-0.5 font-num text-xs text-ink-muted">FY {a.fy}</p>
      <div className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
        <div className="rounded-lg bg-ink-raised p-3">
          <p className="text-ink-muted">Short-term gains booked</p>
          <p className={`mt-1 font-semibold font-num tabular-nums ${tone(a.stcg)}`}>{amt(a.stcg, true)}</p>
        </div>
        <div className="rounded-lg bg-ink-raised p-3">
          <p className="text-ink-muted">Long-term gains booked</p>
          <p className={`mt-1 font-semibold font-num tabular-nums ${tone(a.ltcg)}`}>{amt(a.ltcg, true)}</p>
        </div>
        <div className="col-span-2 rounded-lg border border-ink-up/30 bg-ink-up/5 p-3 sm:col-span-1">
          <p className="text-ink-muted">Tax you could save</p>
          <p className="mt-1 font-semibold font-num tabular-nums text-ink-up">{amt(a.saving)}</p>
        </div>
      </div>
      {a.harvest.length ? (
        <ul className="mt-4 divide-y divide-ink-soft">
          {a.harvest.map((h) => (
            <li key={h.symbol} className="flex flex-wrap items-center gap-3 py-3">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">{h.name || h.symbol}</span>
                <span className="text-sm text-ink-muted">
                  {h.qty} shares
                  {Number(h.short_loss) > 0 && ` · short-term loss ${amt(h.short_loss)}`}
                  {Number(h.long_loss) > 0 && ` · long-term loss ${amt(h.long_loss)}`}
                </span>
              </span>
              <button type="button" onClick={() => ticket.open({ symbol: h.symbol, side: "sell", product: "CNC", qty: h.qty, name: h.name })} className={btnDanger}>
                Sell
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 text-sm text-ink-muted">No holding is in a loss.</p>
      )}
    </motion.section>
  );
}

type Slice = { name: string; pct: number };

/** Every stock once, with its value, invested and share, from the market-cap groups. */
function stockList(a: Analysis) {
  const seen = new Map<string, Analysis["market_cap"][number]["items"][number]>();
  for (const g of a.market_cap) for (const st of g.items) if (!seen.has(st.symbol)) seen.set(st.symbol, st);
  return [...seen.values()];
}

function topSlices(rows: Slice[]): Slice[] {
  const sorted = [...rows].sort((x, y) => y.pct - x.pct);
  if (sorted.length <= 6) return sorted;
  const rest = sorted.slice(5).reduce((t, r) => t + r.pct, 0);
  return [...sorted.slice(0, 5), { name: `${sorted.length - 5} others`, pct: rest }];
}

/** Holdings split three ways in one donut: by stock, sector or market cap. */
function SplitCard({ a }: { a: Analysis }) {
  const series = useSeries();
  const [by, setBy] = useState<"stock" | "sector" | "cap">("stock");
  const [active, setActive] = useState<number | null>(null);
  const stocks = useMemo(() => stockList(a), [a]);
  const slices = topSlices(by === "stock" ? stocks.map((x) => ({ name: x.symbol, pct: Number(x.pct) })) : (by === "sector" ? a.sectors : a.market_cap).map((g) => ({ name: g.name, pct: Number(g.pct) })));
  const tabs: [typeof by, string][] = [
    ["stock", "Stock"],
    ["sector", "Sector"],
    ["cap", "Market cap"],
  ];
  return (
    <motion.section initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="rounded-[10px] border border-ink-line bg-ink-surface p-4 md:p-5" aria-label="Holdings split">
      <div role="group" aria-label="Split by" className="flex gap-1">
        {tabs.map(([k, label]) => (
          <button key={k} type="button" aria-pressed={by === k} onClick={() => setBy(k)} className={`${chip(by === k)} flex-1 justify-center md:flex-none`}>
            {label}
          </button>
        ))}
      </div>
      <div className="mt-4 grid grid-cols-[140px_minmax(0,1fr)] items-center gap-4 md:grid-cols-[180px_minmax(0,1fr)]">
        <Donut className="block w-full" values={slices.map((x) => x.pct)} colors={slices.map((_, i) => series[i % series.length])} half={false} active={active} setActive={setActive} label={slices.map((x) => `${x.name} ${x.pct.toFixed(1)}%`).join(", ")} />
        <ul className="flex flex-col gap-2">
          {slices.map((x, i) => (
            <li key={x.name} onPointerEnter={() => setActive(i)} onPointerLeave={() => setActive(null)} className={`grid grid-cols-[10px_minmax(0,1fr)_auto] items-center gap-2 text-[13px] transition-opacity ${active !== null && active !== i ? "opacity-40" : ""}`}>
              <i className="h-2.5 w-2.5 rounded-sm" style={{ background: series[i % series.length] }} />
              <span className="truncate">{x.name}</span>
              <span className="font-num text-ink-dim">{x.pct.toFixed(1)}%</span>
            </li>
          ))}
        </ul>
      </div>
    </motion.section>
  );
}

/** Best and worst performer, then every stock's return as a bar. */
function Performers({ a, amt, hidden }: { a: Analysis; amt: (v: string, s?: boolean) => string; hidden: boolean }) {
  const rows = useMemo(
    () =>
      stockList(a)
        .map((st) => {
          const pnl = Number(st.value) - Number(st.invested);
          return { symbol: st.symbol, pnl, pct: Number(st.invested) ? (pnl / Number(st.invested)) * 100 : 0 };
        })
        .sort((x, y) => y.pct - x.pct),
    [a],
  );
  if (!rows.length) return null;
  const max = Math.max(0.01, ...rows.map((r) => Math.abs(r.pct)));
  const box = (label: string, r: (typeof rows)[number]) => (
    <div className={`rounded-lg border p-3 ${r.pct < 0 ? "border-ink-down/30 bg-ink-down/5" : "border-ink-up/30 bg-ink-up/5"}`}>
      <p className="text-[11px] text-ink-muted">{label}</p>
      <p className="mt-0.5 font-bold">{r.symbol}</p>
      <p className={`font-num text-[12.5px] ${tone(r.pct)}`}>
        {pctSigned(r.pct)}
        {hidden ? "" : ` · ${amt(r.pnl.toFixed(2), true)}`}
      </p>
    </div>
  );
  return (
    <motion.section initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="rounded-[10px] border border-ink-line bg-ink-surface p-4 md:p-5" aria-label="Returns by stock">
      <div className="grid grid-cols-2 gap-2">
        {box("Best performer", rows[0])}
        {rows.length > 1 && box("Worst performer", rows[rows.length - 1])}
      </div>
      <h2 className="mt-4 mb-3 font-semibold">Returns by stock</h2>
      <ul className="flex flex-col gap-2.5">
        {rows.map((r) => (
          <li key={r.symbol} className="grid grid-cols-[84px_minmax(0,1fr)_64px] items-center gap-2 text-[13px]">
            <span className="truncate">{r.symbol}</span>
            <span className="h-2 rounded-sm bg-ink-soft">
              <i className={`block h-2 rounded-sm ${r.pct < 0 ? "bg-ink-down" : "bg-ink-up"}`} style={{ width: `${Math.max(2, (Math.abs(r.pct) / max) * 100)}%` }} />
            </span>
            <span className={`text-right font-num ${tone(r.pct)}`}>{pctSigned(r.pct)}</span>
          </li>
        ))}
      </ul>
    </motion.section>
  );
}
