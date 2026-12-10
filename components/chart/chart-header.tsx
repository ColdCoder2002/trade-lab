"use client";

import { motion } from "motion/react";
import { useId } from "react";

import { DrawingSheetButton, Icon, type RailProps } from "@/components/chart/drawings/drawing-rail";
import { INTERVALS } from "@/components/chart/intervals";
import type { PriceStyle } from "@/components/chart/series";
import type { Interval, Kind } from "@/lib/api";
import { tradingViewSymbol } from "@/lib/tv";

type Props = {
  symbol: string;
  kind: Kind;
  interval: Interval;
  delivery?: React.ReactNode; // the yellow "D" (stocks), right after the timeframes
  onInterval: (i: Interval) => void;
  style: PriceStyle;
  onStyle: (s: PriceStyle) => void;
  compact: boolean;
  first: boolean;
  onSymbolSearch: () => void;
  onIndicators: () => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  railProps: RailProps;
  onPanel: () => void;
  onClose: () => void;
  /** Show the symbol as plain text (no symbol search), e.g. the Nifty chart on the F&O page. */
  fixedSymbol?: boolean;
  /** Extra buttons at the right end of the header. */
  extra?: React.ReactNode;
};

/** Chart header: symbol search, candle size, delivery, chart type, indicators, undo/redo.
 * Buy / Sell live in the trade bar under the chart. */
export function ChartHeader({ symbol, kind, interval, delivery, onInterval, style, onStyle, compact, first, onSymbolSearch, onIndicators, onUndo, onRedo, canUndo, canRedo, railProps, onPanel, onClose, fixedSymbol, extra }: Props) {
  const cellId = useId();
  const histButton = (label: string, d: string, onClick: () => void, disabled: boolean) => (
    <button
      key={label}
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-30"
    >
      <Icon d={d} className="h-5 w-5" />
    </button>
  );
  const historyButtons = [
    histButton("Undo", "M10 17L5 12l5-5M5 12h12a5 5 0 0 1 0 10h-3", onUndo, !canUndo),
    histButton("Redo", "M18 17l5-5-5-5M23 12H11a5 5 0 0 0 0 10h3", onRedo, !canRedo),
  ];
  return (
        <div className="flex h-12 items-center border-b border-zinc-800">
    <div className="fno-noscroll flex min-w-0 flex-1 items-center gap-1 overflow-x-auto px-2">
      {fixedSymbol ? (
        <span className="shrink-0 px-2 py-1 text-sm font-semibold text-zinc-100">{symbol === "NIFTY50" ? "NIFTY 50" : symbol}</span>
      ) : (
      <button
        type="button"
        onClick={onSymbolSearch}
        aria-label={`Symbol search (${symbol})`}
        title="Change symbol (or just start typing)"
        className="flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-sm font-semibold hover:bg-zinc-800"
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4 text-zinc-400" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="11" cy="11" r="7" />
          <path d="M20 20l-3.5-3.5" />
        </svg>
        {symbol}
      </button>
      )}
      <span className="mx-1 h-5 w-px shrink-0 bg-zinc-800" />
      <div className="isolate flex shrink-0 items-center" role="tablist" aria-label="Interval">
        {INTERVALS.map((i) => (
          <button
            key={i.id}
            role="tab"
            aria-selected={i.id === interval}
            title={`${i.label} candles · ${i.history}`}
            onClick={() => onInterval(i.id)}
            className={`relative shrink-0 rounded-md px-2.5 py-1 text-xs font-medium ${i.id === interval ? "text-white" : "text-zinc-500 hover:text-zinc-200"}`}
          >
            {i.id === interval && <motion.span layoutId={`${cellId}-interval`} className="absolute inset-0 -z-10 rounded-md bg-zinc-800" />}
            {i.label}
          </button>
        ))}
      </div>
      {delivery}
      <span className="mx-1 h-5 w-px shrink-0 bg-zinc-800" />
      {(
        [
          ["candles", "Candles", "M8 4v16M6 8h4v8H6zM16 4v16M14 6h4v6h-4z"],
          ["line", "Line", "M3 17l6-6 4 4 8-8"],
          ["area", "Area", "M3 17l6-6 4 4 8-8v13H3z"],
        ] as [PriceStyle, string, string][]
      ).map(([id, label, icon]) => (
        <button
          key={id}
          onClick={() => onStyle(id)}
          aria-pressed={style === id}
          aria-label={label}
          title={label}
          className={`grid h-8 w-8 shrink-0 place-items-center rounded-md ${style === id ? "bg-zinc-800 text-white" : "text-zinc-500 hover:text-zinc-200"}`}
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
            <path d={icon} />
          </svg>
        </button>
      ))}
      <span className="mx-1 h-5 w-px shrink-0 bg-zinc-800" />
      <button
        onClick={onIndicators}
        aria-haspopup="dialog"
        title="Indicators ( / )"
        className="flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 text-sm text-zinc-300 hover:bg-zinc-800 hover:text-white"
      >
        <span className="font-serif italic">ƒx</span> Indicators
      </button>
      <span className="mx-1 h-5 w-px shrink-0 bg-zinc-800" />
      {historyButtons}
      <DrawingSheetButton {...railProps} />
      <button
        type="button"
        onClick={onPanel}
        aria-label="Open watchlist"
        className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-zinc-400 hover:bg-zinc-800 md:hidden"
      >
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
          <path d="M7 3h10v18l-5-3.5L7 21z" />
        </svg>
      </button>
    </div>
    {extra}
    {!compact && !fixedSymbol && <a
      href={`https://www.tradingview.com/chart/?symbol=${encodeURIComponent(tradingViewSymbol(symbol, kind))}`}
      target="_blank"
      rel="noopener noreferrer"
      title="Open this chart on tradingview.com (their data and tools)"
      className="mx-2 hidden shrink-0 rounded-lg border border-zinc-800 px-2.5 py-1 text-xs text-zinc-300 transition-colors hover:border-sky-500/60 hover:text-sky-300 sm:block"
    >
      TradingView ↗
    </a>}
    {first && (
      <button
        onClick={onClose}
        aria-label="Close chart"
        className="mr-2 grid h-8 w-8 shrink-0 place-items-center rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-white"
      >
        ✕
      </button>
    )}
  </div>
  );
}
