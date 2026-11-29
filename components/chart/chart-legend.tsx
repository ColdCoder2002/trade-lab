"use client";

import { useState } from "react";

import { istLabel, type Ohlcv } from "@/components/chart/chart-theme";
import { Change, LivePrice } from "@/components/common/price";
import { money } from "@/lib/format";

const OPEN_KEY = "tl.chart.legend-open";
const ROWS = 3;

/** Top-left legend: name, live price, OHLC of the hovered bar and the price-pane indicators
 * (first 3, "+N" for the rest, a chevron hides them all; the choice is remembered). */
export function ChartLegend({
  name,
  label,
  ltp,
  change,
  pct,
  bars,
  bar,
  intraday,
  loading,
  extra,
  rows,
}: {
  name: string;
  label: string;
  ltp?: string;
  change?: string;
  pct?: string;
  bars: Ohlcv[];
  bar: Ohlcv | null;
  intraday: boolean;
  loading: boolean;
  extra?: React.ReactNode; // e.g. the delivery line under OHLC
  rows: React.ReactNode[];
}) {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(OPEN_KEY) !== "0";
    } catch {
      return true;
    }
  });
  const [all, setAll] = useState(false);
  const toggle = () => {
    const next = !open;
    setOpen(next);
    setAll(false);
    try {
      localStorage.setItem(OPEN_KEY, next ? "1" : "0");
    } catch {
      // Not remembered in private mode.
    }
  };
  const up = bar ? bar.close >= bar.open : true;
  const idx = bar ? bars.indexOf(bar) : -1;
  const prevClose = idx > 0 ? bars[idx - 1].close : null;
  const diff = bar && prevClose ? bar.close - prevClose : null;
  const shown = open ? (all ? rows : rows.slice(0, ROWS)) : [];
  const more = rows.length - ROWS;

  return (
    <div className="pointer-events-none absolute left-3 top-2 z-10 text-xs tabular-nums">
      <p className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-sm text-zinc-300">{name}</span>
        <span className="text-zinc-500">· {label} · NSE</span>
        {ltp && <LivePrice value={ltp} className="text-sm font-medium" />}
        {pct && <Change change={change} pct={pct} />}
      </p>
      {bar && (
        <p className="mt-0.5 flex flex-wrap gap-x-3">
          <span className="text-zinc-500">{istLabel(bar.raw, intraday)}</span>
          {(["open", "high", "low", "close"] as const).map((k) => (
            <span key={k}>
              <span className="text-zinc-500">{k[0].toUpperCase()}</span> <span className={up ? "text-emerald-400" : "text-red-400"}>{money(bar[k])}</span>
            </span>
          ))}
          {diff !== null && prevClose && (
            <span className={diff >= 0 ? "text-emerald-400" : "text-red-400"}>
              {diff >= 0 ? "+" : ""}
              {money(diff)} ({((diff / prevClose) * 100).toFixed(2)}%)
            </span>
          )}
          {bar.volume > 0 && (
            <span>
              <span className="text-zinc-500">Vol</span> {bar.volume.toLocaleString("en-IN")}
            </span>
          )}
        </p>
      )}
      {extra}
      {loading && <p className="text-zinc-500">Loading…</p>}
      {rows.length > 0 && (
        <div className="mt-1 flex flex-col gap-0.5">
          {shown}
          <div className="pointer-events-auto flex items-center gap-1.5">
            {open && !all && more > 0 && (
              <button type="button" onClick={() => setAll(true)} aria-label={`Show ${more} more indicators`} className="rounded px-1.5 py-0.5 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100">
                +{more}
              </button>
            )}
            <button
              type="button"
              onClick={toggle}
              aria-label={open ? "Hide indicator legend" : "Show indicator legend"}
              aria-expanded={open}
              title={open ? "Hide indicators legend" : "Show indicators legend"}
              className="grid h-6 w-6 place-items-center rounded-md border border-zinc-700 bg-zinc-950/80 text-zinc-400 hover:text-zinc-100"
            >
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d={open ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"} />
              </svg>
            </button>
            {!open && <span className="text-xs text-zinc-500">{rows.length} indicator{rows.length > 1 ? "s" : ""}</span>}
          </div>
        </div>
      )}
    </div>
  );
}
