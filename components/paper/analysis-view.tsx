"use client";

/** Portfolio analysis of delivery paper holdings (Groww style): value vs invested, XIRR vs NIFTY 50,
 * market cap, sectors, asset allocation and tax loss harvesting. */

import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useMemo, useRef, useState } from "react";

import { Card, Page, RequireLogin } from "@/components/auth/require-login";
import { changeClass, Skeleton } from "@/components/common/price";
import { useTheme } from "@/components/layout/theme";
import { EyeIcon } from "@/components/paper/holdings";
import { useTicket } from "@/components/paper/ticket-provider";
import { MASK, useHideAmounts } from "@/components/paper/use-hide";
import { endpoints } from "@/lib/api";
import { rupees } from "@/lib/format";
import { arcs, chartPoints, nearest, plot, RANGES, verdict, type RangeId } from "@/lib/paper/analysis";
import type { Analysis, Group } from "@/lib/paper/types";

// Categorical slots from the validated reference palette, in fixed order (light / dark steps).
const SERIES = {
  light: ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17"],
  dark: ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23"],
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
      <div className="flex items-start gap-3">
        <Link href="/paper" aria-label="Back to paper trading" className="mt-1 grid h-9 w-9 shrink-0 place-items-center rounded-full text-zinc-300 hover:bg-zinc-800">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
            <path d="M19 12H5M11 6l-6 6 6 6" />
          </svg>
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold sm:text-2xl">Portfolio analysis</h1>
          <p className="text-sm text-zinc-500">{a?.as_of ? `All data is computed as of the previous trading day (${day(a.as_of)})` : "Delivery holdings, as of the previous trading day"}</p>
        </div>
      </div>

      {q.error && <p className="mt-10 text-center text-sm text-red-400">{(q.error as Error).message}</p>}
      {!a && !q.error && <Skeleton className="mt-6 h-72" />}
      {a && !a.as_of && (
        <Card className="mt-6 py-12 text-center">
          <p className="font-medium">Nothing to analyse yet</p>
          <p className="mx-auto mt-1 max-w-sm text-sm text-zinc-500">Analysis covers delivery (CNC) holdings and starts the trading day after your first delivery buy.</p>
          <Link href="/paper" className="mt-4 inline-block rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium on-accent hover:bg-emerald-500">
            Back to paper trading
          </Link>
        </Card>
      )}
      {a?.as_of && (
        <div className="mt-6 grid gap-5 lg:grid-cols-2">
          <ValueCard a={a} amt={amt} hidden={hidden} onHide={() => setHidden(!hidden)} />
          <XirrCard a={a} />
          <Split title="Market cap" groups={a.market_cap} amt={amt} hidden={hidden} kind="bar" note="Large = Nifty 50 + Next 50, Mid = Midcap 100, Small = the rest (approximate)." />
          <Split title="Sector allocation" groups={a.sectors} amt={amt} hidden={hidden} kind="donut" />
          <Split title="Asset allocation" groups={a.assets} amt={amt} hidden={hidden} kind="half" note="Cash is today's free cash in the paper wallet." />
          <HarvestCard a={a} amt={amt} />
        </div>
      )}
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
    <motion.section initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="rounded-2xl border border-zinc-800 bg-zinc-950/60 p-5 lg:col-span-2" aria-label="Current vs invested">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="flex items-center gap-2 text-sm text-zinc-400">
            Current <span className="h-2.5 w-2.5 rounded-sm" style={{ background: series[0] }} />
          </p>
          <p className="mt-1 text-2xl font-semibold tabular-nums sm:text-3xl" aria-label="Current value">
            {amt(hp ? hp.value : a.value)}
          </p>
          {!hp && (
            <p className={`mt-1 text-sm tabular-nums ${hidden ? "text-zinc-500" : changeClass(a.pnl)}`}>
              {amt(a.pnl, true)} ({pctText(a.pnl_pct)})
            </p>
          )}
          {hp && <p className="mt-1 text-sm text-zinc-400">{hp.label}</p>}
        </div>
        <div className="text-right">
          <p className="flex items-center justify-end gap-2 text-sm text-zinc-400">
            <span className="h-2.5 w-2.5 rounded-sm bg-zinc-500" /> Invested
            <button type="button" onClick={onHide} aria-label={hidden ? "Show amounts" : "Hide amounts"} aria-pressed={hidden} className="-my-2 -mr-2 ml-1 grid h-9 w-9 place-items-center rounded-full text-zinc-300 hover:bg-zinc-800">
              <EyeIcon off={hidden} />
            </button>
          </p>
          <p className="mt-1 text-2xl font-semibold tabular-nums sm:text-3xl">{amt(hp ? hp.invested : a.invested)}</p>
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
            <path d={p.invested} fill="none" className="stroke-zinc-500" strokeWidth="2" strokeDasharray="5 5" vectorEffect="non-scaling-stroke" />
            <path d={p.value} fill="none" stroke={series[0]} strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            {hover !== null && (
              <>
                <line x1={p.xs[hover]} x2={p.xs[hover]} y1="0" y2={H} className="stroke-zinc-600" strokeWidth="1" vectorEffect="non-scaling-stroke" />
              </>
            )}
          </svg>
        ) : (
          <p className="grid h-56 place-items-center px-6 text-center text-sm text-zinc-500">
            {range === "1D" || range === "1W" ? "No 15-minute candles stored for these stocks for that day yet. Open a stock's chart once to load them." : "The chart fills in as days pass (one point per trading day)."}
          </p>
        )}
        {p && hover !== null && (
          <span
            className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-zinc-950"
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
            className={`min-w-10 rounded-full px-2.5 py-2 text-sm font-medium sm:min-w-12 sm:px-3 ${range === r ? "border border-zinc-300 text-zinc-100" : "border border-transparent text-zinc-400 hover:text-zinc-200"}`}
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
    <motion.section initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }} className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950/60" aria-label="XIRR">
      <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
        <h2 className="text-lg font-semibold">{useX ? "XIRR" : "Returns so far"}</h2>
        <button type="button" onClick={() => setInfo((x) => !x)} aria-expanded={info} aria-label="What is this?" className="grid h-7 w-7 place-items-center rounded-full border border-zinc-600 text-xs text-zinc-400 hover:text-white">
          i
        </button>
      </div>
      <div className="px-5 py-4">
        {v && <p className="text-[15px]">{v.text}</p>}
        <div className="mt-4 flex justify-between">
          <div>
            <p className="text-sm text-zinc-500">Portfolio {useX ? "XIRR" : "return"}</p>
            <p className={`mt-1 text-2xl font-semibold tabular-nums ${changeClass(useX ? a.portfolio.xirr! : (a.portfolio.absolute ?? "0"))}`}>{pctText(useX ? a.portfolio.xirr : a.portfolio.absolute)}</p>
          </div>
          <div className="text-right">
            <p className="text-sm text-zinc-500">NIFTY 50</p>
            <p className={`mt-1 text-2xl font-semibold tabular-nums ${changeClass(useX ? a.nifty.xirr! : (a.nifty.absolute ?? "0"))}`}>{pctText(useX ? a.nifty.xirr : a.nifty.absolute)}</p>
          </div>
        </div>
      </div>
      <p className="border-t border-zinc-800 px-5 py-3 text-sm text-zinc-500">
        {info || !useX
          ? `XIRR is the yearly return counting every buy and sell, its date and today's value. NIFTY 50 gets the same money on the same days.${useX ? "" : ` It appears after 30 days (now ${a.days}); until then this is the simple return.`}`
          : "XIRR shows your true returns by factoring in all buy and sell trades, their dates, and your portfolio's value."}
      </p>
    </motion.section>
  );
}

function Split({ title, groups, amt, hidden, kind, note }: { title: string; groups: Group[]; amt: (v: string) => string; hidden: boolean; kind: "bar" | "donut" | "half"; note?: string }) {
  const series = useSeries();
  const [active, setActive] = useState<number | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const values = groups.map((g) => Number(g.value));
  const color = (i: number) => (title === "Asset allocation" && groups[i].name === "Cash" ? "#71717a" : series[i % series.length]);
  return (
    <motion.section initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="rounded-2xl border border-zinc-800 bg-zinc-950/60 p-5" aria-label={title}>
      <h2 className="text-lg font-semibold">{title}</h2>
      {kind === "bar" && (
        <div className="mt-5 flex h-11 gap-0.5 overflow-hidden rounded-xl" role="img" aria-label={groups.map((g) => `${g.name} ${g.pct}%`).join(", ")}>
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
      <div className="mt-5 flex justify-between text-sm text-zinc-500">
        <span>{title === "Sector allocation" ? "Sector" : title === "Market cap" ? "Market cap" : "Assets"}</span>
        <span>Current (invested)</span>
      </div>
      <ul className="mt-2 divide-y divide-zinc-800/70">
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
                  <span className="flex items-center gap-1.5 text-[15px]">
                    <span className="truncate">{g.name}</span>
                    {canOpen && (
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden className={`shrink-0 text-zinc-500 transition-transform ${isOpen ? "rotate-180" : ""}`}>
                        <path d="m6 9 6 6 6-6" />
                      </svg>
                    )}
                  </span>
                  <span className="text-sm text-zinc-500">
                    {g.name === "Cash" ? "" : `${g.stocks} stock${g.stocks === 1 ? "" : "s"} · `}
                    {Number(g.pct).toFixed(2)}%
                  </span>
                </span>
                <span className="text-right tabular-nums">
                  <span className={`block text-[15px] ${hidden || g.name === "Cash" ? "" : changeClass(pnl)}`}>{amt(g.value)}</span>
                  {g.name !== "Cash" && <span className="text-sm text-zinc-500">({amt(g.invested)})</span>}
                </span>
              </button>
              <AnimatePresence initial={false}>
                {isOpen && (
                  <motion.ul
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    className="ml-4 overflow-hidden border-l border-zinc-800 pl-3"
                    aria-label={`${g.name} stocks`}
                  >
                    {g.items.map((st) => {
                      const sp = String(Number(st.value) - Number(st.invested));
                      return (
                        <li key={st.symbol}>
                          <Link href={`/stock/${st.symbol}`} className="flex items-center gap-3 rounded-lg px-2 py-2.5 hover:bg-zinc-900">
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm">{st.name || st.symbol}</span>
                              <span className="text-xs text-zinc-500">
                                {st.qty} share{st.qty === 1 ? "" : "s"} · {Number(st.pct).toFixed(2)}%
                              </span>
                            </span>
                            <span className="text-right text-sm tabular-nums">
                              <span className={`block ${hidden ? "" : changeClass(sp)}`}>{amt(st.value)}</span>
                              <span className="text-xs text-zinc-500">({amt(st.invested)})</span>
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
      {note && <p className="mt-2 text-xs text-zinc-500">{note}</p>}
    </motion.section>
  );
}

function Donut({ values, colors, half, active, setActive, label }: { values: number[]; colors: string[]; half: boolean; active: number | null; setActive: (i: number | null) => void; label: string }) {
  const r = 100;
  const paths = half ? arcs(values, r, 72, 1.5, 180, -90) : arcs(values, r, 66);
  return (
    <svg viewBox={half ? "0 0 200 104" : "0 0 200 200"} className={`mx-auto mt-5 block ${half ? "w-56" : "w-48"}`} role="img" aria-label={label}>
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
    <motion.section initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="rounded-2xl border border-zinc-800 bg-zinc-950/60 p-5 lg:col-span-2" aria-label="Tax loss harvesting">
      <h2 className="text-lg font-semibold">Tax loss harvesting</h2>
      <p className="mt-1 text-sm text-zinc-500">Loss-making holdings you could sell to cut this year&apos;s capital gains tax (FY {a.fy}). Want to keep the stock? Buy it back later; check the rules first.</p>
      <div className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
        <div className="rounded-xl bg-zinc-900/60 p-3">
          <p className="text-zinc-500">Short-term gains booked</p>
          <p className={`mt-1 font-semibold tabular-nums ${changeClass(a.stcg)}`}>{amt(a.stcg, true)}</p>
        </div>
        <div className="rounded-xl bg-zinc-900/60 p-3">
          <p className="text-zinc-500">Long-term gains booked</p>
          <p className={`mt-1 font-semibold tabular-nums ${changeClass(a.ltcg)}`}>{amt(a.ltcg, true)}</p>
        </div>
        <div className="col-span-2 rounded-xl bg-emerald-500/10 p-3 sm:col-span-1">
          <p className="text-zinc-500">Tax you could save</p>
          <p className="mt-1 font-semibold tabular-nums text-emerald-400">{amt(a.saving)}</p>
        </div>
      </div>
      {a.harvest.length ? (
        <ul className="mt-4 divide-y divide-zinc-800/70">
          {a.harvest.map((h) => (
            <li key={h.symbol} className="flex flex-wrap items-center gap-3 py-3">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px]">{h.name || h.symbol}</span>
                <span className="text-sm text-zinc-500">
                  {h.qty} shares
                  {Number(h.short_loss) > 0 && ` · short-term loss ${amt(h.short_loss)}`}
                  {Number(h.long_loss) > 0 && ` · long-term loss ${amt(h.long_loss)}`}
                </span>
              </span>
              <button type="button" onClick={() => ticket.open({ symbol: h.symbol, side: "sell", product: "CNC", qty: h.qty, name: h.name })} className="rounded-lg bg-red-600 px-3 py-1.5 text-sm font-medium on-accent hover:bg-red-500">
                Sell
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 text-sm text-zinc-400">No holding is in a loss right now.</p>
      )}
      <p className="mt-3 text-xs text-zinc-500">Estimate only (paper trades, rates of the year, 4% cess, LTCG exemption). Losses count against gains booked this year; with no gains booked, there is nothing to save yet.</p>
    </motion.section>
  );
}
