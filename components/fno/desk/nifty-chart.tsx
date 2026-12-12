"use client";

import { useEffect, useMemo, useState } from "react";

import { ChartCell } from "@/components/chart/chart-cell";
import { DrawingRail } from "@/components/chart/drawings/drawing-rail";
import { LevelsMenu } from "@/components/fno/desk/levels-menu";
import { useSim } from "@/components/fno/sim/sim-context";
import { useFnoLevels } from "@/hooks/use-fno-levels";
import type { CellApi, GlobalDraw } from "@/components/chart/types";
import type { Interval } from "@/lib/api";
import type { CursorMode, Magnet, ToolKind } from "@/lib/drawings/types";
import { chartLines } from "@/lib/fno/levels";
import type { TradeMark } from "@/lib/fno/marks";

const TF_KEY = "tl.fno.tf.v1";
const TFS: Interval[] = ["5m", "15m", "1h", "2h", "4h", "1d", "1w", "1mo"];
// the simulator holds today's minutes and the two sessions before (5m)
const SIM_TFS: Interval[] = ["5m", "15m"];
const SIM_LEN: Partial<Record<Interval, number>> = { "5m": 300, "15m": 900 };

/** The pro chart (drawing tools, indicators, timeframes) for Nifty 50, moved by live ticks.
 * The ⛶ button fills the screen with it; Esc or the button again brings the page back. */
export function NiftyChart({
  ltp,
  change,
  pct,
  overlay,
  marks,
  context,
}: {
  ltp: string;
  change: string;
  pct: string | null;
  overlay?: React.ReactNode;
  /** B / S marks of paper trades. */
  marks?: TradeMark[];
  /** For the price-action levels: market live, India VIX change %, OI support / resistance. */
  context: { live: boolean; vixPct: string | null; support: string | null; resistance: string | null };
}) {
  const lv = useFnoLevels(context.live, context.vixPct);
  const sim = useSim();
  const lines = chartLines(lv.data, context, lv.on);
  const [tool, setTool] = useState<ToolKind | null>(null);
  const [cursor, setCursor] = useState<CursorMode>("cross");
  const [magnet, setMagnet] = useState<Magnet>("off");
  const [stay, setStay] = useState(false);
  const [lockAll, setLockAll] = useState(false);
  const [hideAll, setHideAll] = useState(false);
  const [emoji, setEmoji] = useState("😀");
  const [api, setApi] = useState<CellApi | null>(null);
  const [full, setFull] = useState(false);
  const [interval, setIntervalState] = useState<Interval>(() => {
    try {
      const v = localStorage.getItem(TF_KEY) as Interval | null;
      return v && TFS.includes(v) ? v : "5m";
    } catch {
      return "5m";
    }
  });
  const setTf = (i: Interval) => {
    setIntervalState(i);
    try {
      localStorage.setItem(TF_KEY, i);
    } catch {
      // Not remembered in private mode.
    }
  };

  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !tool && setFull(false);
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", onKey);
    };
  }, [full, tool]);

  const shown: Interval = sim && !SIM_TFS.includes(interval) ? "5m" : interval;
  const len = SIM_LEN[shown] ?? 300;
  // simulator candles: rebuilt when a new candle starts, moved by the ticks in between
  const bucket = sim ? Math.floor(sim.ts / len) : 0;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- rebuilt once per candle
  const simCandles = useMemo(() => sim?.day.indexCandles(sim.ts, len), [sim?.day, bucket, len]);

  const g: GlobalDraw = { tool, setTool, cursor, setCursor, magnet, setMagnet, stay, setStay, lockAll, setLockAll, hideAll, setHideAll, emoji, setEmoji };
  const fullButton = (
    <button
      type="button"
      onClick={() => setFull(!full)}
      title={full ? "Exit full screen (Esc)" : "Full screen"}
      aria-label={full ? "Exit full screen" : "Full screen"}
      aria-pressed={full}
      className="mx-1 grid h-8 w-8 shrink-0 place-items-center rounded-md text-zinc-400 hover:bg-zinc-800 hover:text-white"
    >
      <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
        {full ? <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /> : <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />}
      </svg>
    </button>
  );

  return (
    <div className={full ? "fixed inset-0 z-[80] flex bg-zinc-950" : "flex h-full min-h-0"} data-testid="nifty-chart">
      <DrawingRail {...g} onRemoveAll={() => api?.removeAll()} onZoomOut={() => api?.zoomOut()} count={api?.count ?? 0} />
      <div className="grid min-h-0 min-w-0 flex-1">
        <ChartCell
          symbol="NIFTY50"
          meta={{ name: "Nifty 50", kind: "INDEX", ltp, change, pct: pct ?? undefined }}
          interval={shown}
          setTf={(i) => (!sim || SIM_TFS.includes(i) ? setTf(i) : undefined)}
          active
          onActivate={() => {}}
          compact={false}
          first={false}
          onClose={() => setFull(false)}
          g={g}
          register={setApi}
          onSymbol={() => {}}
          onPanel={() => {}}
          tick={Number(ltp)}
          overlay={overlay}
          fixedSymbol
          headerExtra={
            <>
              <LevelsMenu data={lv.data} on={lv.on} toggle={lv.toggle} />
              {fullButton}
            </>
          }
          marks={marks}
          lines={lines}
          candles={simCandles}
          tickAt={sim?.ts}
        />
      </div>
    </div>
  );
}
