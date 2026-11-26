"use client";

/** Groww-style holdings: summary card (value, 1D / total returns, invested) and a list with intraday sparklines. */

import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { changeClass } from "@/components/common/price";
import { Card } from "@/components/auth/require-login";
import { useTicket } from "@/components/paper/ticket-provider";
import { MASK } from "@/components/paper/use-hide";
import { endpoints } from "@/lib/api";
import { money, rupees } from "@/lib/format";
import { lastSession, nextMode, sortHoldings, sparkPath, summarize, SORTS, VALUE_MODES, type SortKey, type ValueMode } from "@/lib/paper/portfolio";
import type { Holding } from "@/lib/paper/types";


function signedPct(v: string): string {
  return `${Number(v) >= 0 ? "" : "-"}${Math.abs(Number(v)).toFixed(2)}%`;
}

export function Holdings({ rows, hidden, onHide, empty }: { rows: Holding[]; hidden: boolean; onHide: () => void; empty: React.ReactNode }) {
  const [sort, setSort] = useState<SortKey>("value");
  const [mode, setMode] = useState<ValueMode>("current");
  const [sortOpen, setSortOpen] = useState(false);
  const [openRow, setOpenRow] = useState<string | null>(null);
  const s = useMemo(() => summarize(rows), [rows]);
  const sorted = useMemo(() => sortHoldings(rows, sort), [rows, sort]);
  if (!rows.length) return <>{empty}</>;
  const amt = (v: string, signed = false) => (hidden ? MASK : rupees(v, signed));

  return (
    <div className="space-y-4">
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.18em] text-zinc-400">Holdings ({s.count})</p>
            <p className="mt-1 text-3xl font-semibold tabular-nums" aria-label="Holdings value">
              {amt(s.value)}
            </p>
          </div>
          <span className="flex gap-2">
          <Link href="/paper/analysis" aria-label="Portfolio analysis" title="Portfolio analysis" className="grid h-11 w-11 place-items-center rounded-full border border-zinc-700 text-zinc-300 hover:bg-zinc-800">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
              <path d="M5 20V11M10 20V5M15 20v-6M20 20V8" />
            </svg>
          </Link>
          <button
            type="button"
            onClick={onHide}
            aria-label={hidden ? "Show amounts" : "Hide amounts"}
            aria-pressed={hidden}
            className="grid h-11 w-11 place-items-center rounded-full border border-zinc-700 text-zinc-300 hover:bg-zinc-800"
          >
            <EyeIcon off={hidden} />
          </button>
          </span>
        </div>
        <div className="my-4 border-t border-dashed border-zinc-700" />
        <dl className="space-y-3 text-[15px]">
          <div className="flex justify-between">
            <dt className="text-zinc-400">1D returns</dt>
            <dd className={`tabular-nums ${hidden ? "" : changeClass(s.day)}`}>
              {amt(s.day, true)} <span className="text-sm">({signedPct(s.dayPct)})</span>
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-zinc-400">Total returns</dt>
            <dd className={`tabular-nums ${hidden ? "" : changeClass(s.total)}`}>
              {amt(s.total, true)} <span className="text-sm">({signedPct(s.totalPct)})</span>
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-zinc-400">Invested</dt>
            <dd className="tabular-nums">{amt(s.invested)}</dd>
          </div>
        </dl>
      </motion.div>

      <div className="flex items-center justify-between text-sm">
        <div className="relative">
          <button type="button" onClick={() => setSortOpen((o) => !o)} aria-expanded={sortOpen} className="flex items-center gap-2 border-b border-dashed border-zinc-500 pb-0.5 text-zinc-300">
            Sort
            <svg width="16" height="12" viewBox="0 0 16 12" aria-hidden className="text-zinc-400">
              <path d="M1 1h14M1 6h9M1 11h5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
          <AnimatePresence>
            {sortOpen && (
              <motion.div
                role="menu"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="absolute left-0 top-8 z-20 w-48 overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900 py-1 shadow-2xl"
              >
                {SORTS.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={sort === o.id}
                    onClick={() => {
                      setSort(o.id);
                      setSortOpen(false);
                    }}
                    className={`block w-full px-3 py-2 text-left hover:bg-zinc-800 ${sort === o.id ? "text-emerald-400" : "text-zinc-200"}`}
                  >
                    {o.label}
                  </button>
                ))}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
        <button type="button" onClick={() => setMode(nextMode(mode))} className="flex items-center gap-2 text-zinc-300" aria-label={`Showing ${VALUE_MODES.find((m) => m.id === mode)?.label}; tap to switch`}>
          <span className="text-zinc-400">&lt;&gt;</span>
          <span className="border-b border-dashed border-zinc-500 pb-0.5">{VALUE_MODES.find((m) => m.id === mode)?.label}</span>
        </button>
      </div>

      <Card className="overflow-hidden p-0 sm:p-0">
        {sorted.map((h) => (
          <HoldingRow key={h.symbol} h={h} mode={mode} hidden={hidden} open={openRow === h.symbol} onToggle={() => setOpenRow(openRow === h.symbol ? null : h.symbol)} />
        ))}
      </Card>
    </div>
  );
}

function HoldingRow({ h, mode, hidden, open, onToggle }: { h: Holding; mode: ValueMode; hidden: boolean; open: boolean; onToggle: () => void }) {
  const ticket = useTicket();
  const value = h.value ?? h.invested;
  const dayPct = h.prev_close && Number(h.prev_close) ? (((Number(h.ltp ?? h.prev_close) - Number(h.prev_close)) / Number(h.prev_close)) * 100).toFixed(2) : "0";
  const right =
    mode === "current"
      ? { top: hidden ? MASK : rupees(value), tone: changeClass(h.pnl), sub: hidden ? "" : `(${rupees(h.invested)})` }
      : mode === "returns"
        ? { top: hidden ? MASK : rupees(h.pnl, true), tone: changeClass(h.pnl), sub: `(${signedPct(h.pnl_pct)})` }
        : { top: hidden ? MASK : rupees(h.day_change, true), tone: changeClass(h.day_change), sub: `(${signedPct(dayPct)})` };
  return (
    <div className="border-b border-zinc-800/80 last:border-0">
      <button type="button" onClick={onToggle} aria-expanded={open} className="grid w-full grid-cols-[1fr_auto] items-center gap-3 px-4 py-4 text-left hover:bg-zinc-900/50 sm:grid-cols-[1fr_160px_auto]">
        <span className="min-w-0">
          <span className="block truncate text-[15px] font-medium">{h.name || h.symbol}</span>
          <span className="text-sm text-zinc-500">
            {h.qty} share{h.qty === 1 ? "" : "s"} · avg {money(h.avg)}
          </span>
        </span>
        <Sparkline symbol={h.symbol} className="hidden sm:block" />
        <span className="text-right">
          <span className={`block text-[15px] font-medium tabular-nums ${hidden ? "" : right.tone}`}>{right.top}</span>
          <span className="text-sm tabular-nums text-zinc-500">{right.sub}</span>
        </span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="flex flex-wrap items-center gap-2 px-4 pb-4">
              <Sparkline symbol={h.symbol} className="w-full sm:hidden" wide />
              <span className="text-xs text-zinc-500 tabular-nums">LTP {h.ltp ? money(h.ltp) : "—"}</span>
              <span className="ml-auto flex gap-2">
                <Link href={`/stock/${h.symbol}`} className="rounded-lg border border-zinc-700 px-3 py-1.5 text-sm hover:bg-zinc-800">
                  Chart
                </Link>
                <button type="button" onClick={() => ticket.open({ symbol: h.symbol, side: "buy", product: "CNC", name: h.name })} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-medium on-accent hover:bg-emerald-500">
                  Buy more
                </button>
                <button type="button" onClick={() => ticket.open({ symbol: h.symbol, side: "sell", product: "CNC", qty: h.qty, name: h.name })} className="rounded-lg bg-red-600 px-3 py-1.5 text-sm font-medium on-accent hover:bg-red-500">
                  Sell
                </button>
              </span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Last session's 15-minute closes against the previous close (dashed), like Groww. */
function Sparkline({ symbol, className = "", wide = false }: { symbol: string; className?: string; wide?: boolean }) {
  const q = useQuery({ queryKey: ["candles", symbol, "15m", "1w"], queryFn: () => endpoints.candles(symbol, "15m", "1w"), staleTime: 5 * 60_000 });
  const w = wide ? 320 : 160;
  const hgt = wide ? 48 : 36;
  const { closes, base } = lastSession(q.data?.candles ?? []);
  const { points, baseY } = sparkPath(closes, base, w, hgt);
  const up = closes.length > 1 && closes[closes.length - 1] >= (base ?? closes[0]);
  return (
    <svg viewBox={`0 0 ${w} ${hgt}`} preserveAspectRatio="none" className={`h-9 ${className}`} aria-hidden data-spark={points ? (up ? "up" : "down") : "none"}>
      {baseY !== null && <line x1="0" x2={w} y1={baseY} y2={baseY} stroke="currentColor" strokeDasharray="3 3" className="text-zinc-600" strokeWidth="1" />}
      {points && <polyline points={points} fill="none" stroke={up ? "#10b981" : "#ef4444"} strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
    </svg>
  );
}

export function EyeIcon({ off }: { off: boolean }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
      {off && <path d="M3 3l18 18" strokeLinecap="round" />}
    </svg>
  );
}
