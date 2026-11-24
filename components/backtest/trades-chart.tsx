"use client";

import { useQuery } from "@tanstack/react-query";
import { CandlestickSeries, createChart, type IChartApi, type UTCTimestamp } from "lightweight-charts";
import { useEffect, useRef, useState } from "react";

import { endpoints } from "@/lib/api";
import { CHART_INTERVAL, REASON_LABEL } from "@/lib/backtest/form";
import type { BacktestResult } from "@/lib/backtest/types";
import { money, rupees } from "@/lib/format";
import { DOWN, UP, baseOptions, chartTime, istLabel, toOhlcv } from "@/components/chart/chart-theme";
import { Skeleton } from "@/components/common/price";
import { TradeOverlay, type TradeMark } from "@/components/backtest/trade-overlay";

const IST_SHIFT = 19800; // chart times are shifted to IST

function Toggle({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`rounded-full border px-2.5 py-0.5 text-xs transition-colors ${
        on ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300" : "border-zinc-800 text-zinc-400 hover:text-zinc-200"
      }`}
    >
      {children}
    </button>
  );
}

/**
 * Price candles of the tested period with every trade drawn as a band over its holding
 * period. Hover shows the trade; clicking selects it (and its stop / target zones);
 * selecting from outside zooms to it.
 */
export function TradesChart({
  r,
  selected = null,
  onSelect,
  className = "h-80 sm:h-[28rem]",
}: {
  r: BacktestResult;
  selected?: number | null;
  onSelect?: (i: number | null) => void;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const overlay = useRef<TradeOverlay | null>(null);
  const times = useRef<UTCTimestamp[]>([]);
  const [labels, setLabels] = useState(true);
  const [zones, setZones] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const pick = useRef(onSelect);
  useEffect(() => {
    pick.current = onSelect;
  }, [onSelect]);
  const interval = CHART_INTERVAL[r.timeframe];
  const { data, isLoading, error } = useQuery({
    queryKey: ["candles", r.symbol, interval, "all"],
    queryFn: () => endpoints.candles(r.symbol, interval, "all"),
  });

  useEffect(() => {
    if (!box.current || !data) return;
    const bars = toOhlcv(data.candles.filter((c) => c.t >= r.start_t && c.t <= r.end_t));
    times.current = bars.map((b) => b.time);
    const c = createChart(box.current, baseOptions(r.product === "MIS"));
    // a vertical swipe on a phone scrolls the page instead of panning the price axis
    c.applyOptions({ handleScroll: { vertTouchDrag: false } });
    const price = c.addSeries(CandlestickSeries, { upColor: UP, downColor: DOWN, borderVisible: false, wickUpColor: UP, wickDownColor: DOWN });
    price.setData(bars);
    const prim = new TradeOverlay();
    prim.attachTo(c, price);
    overlay.current = prim;

    const at = (time: unknown) => {
      if (time === undefined || time === null) return null;
      const t = Number(time) - IST_SHIFT;
      const hit = r.trades.findIndex((x) => t >= x.entry_t && t <= x.exit_t);
      return hit >= 0 ? hit : null;
    };
    c.subscribeClick((p) => pick.current?.(at(p.time)));
    c.subscribeCrosshairMove((p) => setHover(at(p.time)));
    c.timeScale().fitContent();
    chart.current = c;
    return () => {
      c.remove();
      chart.current = null;
      overlay.current = null;
    };
  }, [data, r]);

  useEffect(() => {
    const marks: TradeMark[] = r.trades.map((t) => ({
      from: chartTime(t.entry_t),
      to: chartTime(t.exit_t),
      long: t.side === "long",
      entry: Number(t.entry_price),
      exit: Number(t.exit_price),
      stop: t.initial_stop === null ? null : Number(t.initial_stop),
      target: t.target === null ? null : Number(t.target),
      win: Number(t.net_pnl) >= 0,
      open: t.is_open,
      label: `${Number(t.pnl_pct) >= 0 ? "+" : ""}${Number(t.pnl_pct).toFixed(1)}%`,
    }));
    const ring = document.documentElement.dataset.theme === "light" ? "#ffffff" : "#09090b";
    overlay.current?.set(marks, { labels, zones, ring });
  }, [r, data, labels, zones]);

  useEffect(() => {
    overlay.current?.focus(selected, hover);
  }, [selected, hover, data]);

  useEffect(() => {
    const c = chart.current;
    if (!c || selected === null || !r.trades[selected]) return;
    const t = r.trades[selected];
    const from = times.current.indexOf(chartTime(t.entry_t));
    const to = times.current.indexOf(chartTime(t.exit_t));
    if (from < 0) return;
    const end = to < 0 ? from : to;
    const pad = Math.max(10, Math.round((end - from) * 0.6));
    c.timeScale().setVisibleLogicalRange({ from: from - pad, to: end + pad });
  }, [selected, r, data]);

  const shown = hover ?? selected;
  const t = shown !== null ? r.trades[shown] : undefined;
  const wins = r.trades.filter((x) => Number(x.net_pnl) >= 0).length;

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] text-zinc-500">
        <div className="flex gap-1.5">
          <Toggle on={labels} onClick={() => setLabels(!labels)}>
            Result labels
          </Toggle>
          <Toggle on={zones} onClick={() => setZones(!zones)}>
            SL / target zones
          </Toggle>
        </div>
        <span>
          <span className="text-emerald-400">▮</span> winning trade ({wins}) · <span className="text-red-400">▮</span> losing trade ({r.trades.length - wins})
        </span>
        <span>
          <span className="text-sky-400">●</span> entry · <span className="text-emerald-400">●</span>/<span className="text-red-400">●</span> exit
        </span>
        {onSelect && <span>Hover for details · tap to select and zoom</span>}
      </div>
      <div className={`relative w-full ${className}`}>
        <div ref={box} className="absolute inset-0" aria-label="Trades on chart" />
        {t && shown !== null && (
          <div
            className="pointer-events-none absolute left-2 top-3 z-10 hidden w-64 rounded-xl border border-zinc-700/80 bg-zinc-950/90 p-3 text-xs shadow-xl backdrop-blur sm:block"
            data-testid="trade-card"
          >
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-semibold text-zinc-100">
                #{shown + 1} {t.side === "long" ? "Long" : "Short"}
              </span>
              <span className={`text-sm font-bold tabular-nums ${Number(t.net_pnl) >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                {Number(t.pnl_pct) >= 0 ? "+" : ""}
                {money(t.pnl_pct)}%
              </span>
            </div>
            <div className="mt-2 space-y-1 tabular-nums text-zinc-300">
              <div className="flex justify-between gap-2">
                <span className="text-zinc-500">{t.side === "long" ? "Buy" : "Sell"}</span>
                <span>
                  {istLabel(t.entry_t, r.product === "MIS")} · ₹{money(t.entry_price)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-zinc-500">{t.is_open ? "Still open" : "Exit"}</span>
                <span>
                  {istLabel(t.exit_t, r.product === "MIS")} · ₹{money(t.exit_price)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-zinc-500">P&L</span>
                <span className={Number(t.net_pnl) >= 0 ? "text-emerald-400" : "text-red-400"}>{rupees(t.net_pnl, true)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-zinc-500">Held · exit by</span>
                <span>
                  {r.product === "MIS" ? `${t.bars_held} candles` : `${t.days_held} days`} · {REASON_LABEL[t.exit_reason]}
                </span>
              </div>
            </div>
          </div>
        )}
        {isLoading && <Skeleton className="absolute inset-0" />}
        {error && <p className="absolute inset-0 grid place-items-center text-sm text-red-400">{(error as Error).message}</p>}
      </div>
    </div>
  );
}
