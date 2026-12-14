"use client";

import { motion } from "motion/react";
import { useEffect, useState } from "react";

import { ChartCell } from "@/components/chart/chart-cell";
import { LAYOUTS, ObjectTree, RightStrip, WatchlistPanel, type LayoutId, type SidePanel } from "@/components/chart/chart-side";
import { DrawingRail } from "@/components/chart/drawings/drawing-rail";
import type { CellApi, GlobalDraw } from "@/components/chart/types";
import type { Interval, Kind } from "@/lib/api";
import type { CursorMode, Magnet, ToolKind } from "@/lib/drawings/types";

type Props = {
  symbol: string;
  name: string;
  kind: Kind;
  ltp?: string;
  change?: string;
  pct?: string;
  /** Today's open / high / low so far (live quote). */
  day?: { open?: string; high?: string; low?: string };
  onClose: () => void;
};

const LAYOUT_KEY = "tl.chart.layout.v1";

/** Full-screen chart terminal: drawing rail, one to four charts, watchlist / object tree panels. */
export function ProChart({ symbol, name, kind, ltp, change, pct, day, onClose }: Props) {
  const [tool, setTool] = useState<ToolKind | null>(null);
  const [cursor, setCursor] = useState<CursorMode>("cross");
  const [magnet, setMagnet] = useState<Magnet>("off");
  const [stay, setStay] = useState(false);
  const [lockAll, setLockAll] = useState(false);
  const [hideAll, setHideAll] = useState(false);
  const [emoji, setEmoji] = useState("😀");
  const [layout, setLayoutState] = useState<LayoutId>(() => {
    try {
      const v = localStorage.getItem(LAYOUT_KEY);
      return v && v in LAYOUTS ? (v as LayoutId) : "1";
    } catch {
      return "1";
    }
  });
  const [cells, setCells] = useState<{ symbol: string; interval: Interval }[]>([{ symbol, interval: "1d" }]);
  const [active, setActive] = useState(0);
  // Wide screens open the watchlist next to the chart, like TradingView.
  const [panel, setPanel] = useState<SidePanel>(() => (typeof window !== "undefined" && window.innerWidth >= 1280 ? "watchlist" : null));
  const [api, setApi] = useState<CellApi | null>(null);
  const n = LAYOUTS[layout].n;
  const shown = Array.from({ length: n }, (_, i) => cells[i] ?? cells[0]);
  const activeIdx = Math.min(active, n - 1);

  useEffect(() => {
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, []);

  const setLayout = (l: LayoutId) => {
    setLayoutState(l);
    try {
      localStorage.setItem(LAYOUT_KEY, l);
    } catch {
      // Not remembered in private mode.
    }
  };
  const patchCell = (i: number, p: Partial<{ symbol: string; interval: Interval }>) =>
    setCells((prev) => {
      const next = Array.from({ length: Math.max(prev.length, n) }, (_, k) => prev[k] ?? prev[0]);
      next[i] = { ...next[i], ...p };
      return next;
    });

  const g: GlobalDraw = { tool, setTool, cursor, setCursor, magnet, setMagnet, stay, setStay, lockAll, setLockAll, hideAll, setHideAll, emoji, setEmoji };
  const railProps = { ...g, onRemoveAll: () => api?.removeAll(), onZoomOut: () => api?.zoomOut(), count: api?.count ?? 0 };

  return (
    <motion.div
      role="dialog"
      aria-label={`${symbol} advanced chart`}
      className="fixed inset-0 z-[80] flex flex-col bg-zinc-950"
      initial={{ opacity: 0, scale: 0.98 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.98 }}
      transition={{ duration: 0.2 }}
    >
      <div className="relative flex min-h-0 flex-1">
        <DrawingRail {...railProps} />
        <div className={`grid min-h-0 min-w-0 flex-1 gap-px bg-zinc-800 ${LAYOUTS[layout].grid}`}>
          {shown.map((c, i) => (
            <ChartCell
              key={`${i}:${c.symbol}`}
              symbol={c.symbol}
              meta={c.symbol === symbol ? { name, kind, ltp, change, pct, ...day } : undefined}
              interval={c.interval}
              setTf={(iv) => patchCell(i, { interval: iv })}
              active={i === activeIdx}
              onActivate={() => setActive(i)}
              compact={n > 1}
              first={i === 0}
              onClose={onClose}
              g={g}
              register={setApi}
              onSymbol={(s) => patchCell(i, { symbol: s })}
              onPanel={() => {
                setActive(i);
                setPanel("watchlist");
              }}
            />
          ))}
        </div>
        {panel && (
          <aside className="absolute inset-y-0 right-0 z-30 flex w-72 max-w-[85vw] flex-col border-l border-zinc-800 bg-zinc-950 shadow-2xl md:right-16 lg:static lg:shrink-0 lg:shadow-none" aria-label="Side panel">
            <div className="flex items-center gap-1 border-b border-zinc-800 px-2 py-1.5">
              {(["watchlist", "tree"] as const).map((id) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setPanel(id)}
                  aria-pressed={panel === id}
                  className={`rounded-md px-2.5 py-1 text-sm ${panel === id ? "bg-zinc-800 text-white" : "text-zinc-400 hover:text-zinc-100"}`}
                >
                  {id === "watchlist" ? "Watchlist" : "Object tree"}
                </button>
              ))}
              <button type="button" onClick={() => setPanel(null)} aria-label="Close panel" className="ml-auto grid h-7 w-7 place-items-center rounded-md text-zinc-400 hover:bg-zinc-800 hover:text-white">
                ✕
              </button>
            </div>
            <div className="min-h-0 flex-1">
              {panel === "watchlist" ? <WatchlistPanel active={shown[activeIdx].symbol} onPick={(s) => patchCell(activeIdx, { symbol: s })} /> : <ObjectTree api={api} />}
            </div>
          </aside>
        )}
        <RightStrip panel={panel} setPanel={setPanel} layout={layout} setLayout={setLayout} />
      </div>
    </motion.div>
  );
}
