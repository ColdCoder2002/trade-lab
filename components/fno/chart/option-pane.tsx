"use client";

import { useEffect, useMemo, useState } from "react";

import { ChartWait, FnoChart } from "@/components/fno/chart/fno-chart";
import type { Action } from "@/components/fno/desk/order-box";
import { TradeButtons } from "@/components/fno/live/bits";
import { LowerPicker, OptionStats, lowerLine, type LowerKey } from "@/components/fno/live/desktop";
import { useFnoChart } from "@/hooks/use-fno-live";
import type { PriceLevel, TradeMark } from "@/lib/fno/marks";
import { joinBars, joinPoints } from "@/lib/fno/candles";
import { expiryLong, f0, findSide, oiChange, sideLabel, type ChartTab, type LiveSnapshot, type PrevOi } from "@/lib/fno/live";

/** One option's premium chart with its OI / IV / delta / theta line and the trade bar. */
export function OptionPane({
  snap,
  prevOi,
  tab,
  updatedAt,
  live,
  onTrade,
  bar = true,
  marks,
  levels,
}: {
  snap: LiveSnapshot;
  prevOi: PrevOi | undefined;
  tab: Extract<ChartTab, { kind: "option" }>;
  updatedAt: number;
  live: boolean;
  onTrade: (action: Action) => void;
  /** B / S marks and the open position's entry / stop / target (paper trades). */
  marks?: TradeMark[];
  levels?: PriceLevel[];
  /** the lot / Buy / Sell bar at the bottom (the phone draws its own) */
  bar?: boolean;
}) {
  const [lowerKey, setLowerKey] = useState<LowerKey>("oi");
  const [minutes, setMinutes] = useState(5);
  const [asLine, setAsLine] = useState(false);
  const [full, setFull] = useState(false);
  const found = findSide(snap.rows, tab.token);
  const ch = useFnoChart(tab.token, found ? Number(found.q.ltp) : undefined, updatedAt, live);
  const lower = useMemo(() => {
    const l = lowerLine(ch.data, lowerKey);
    return l ? { ...l, points: joinPoints(l.points, minutes) } : null;
  }, [ch.data, lowerKey, minutes]);
  const bars = useMemo(() => joinBars(ch.bars, minutes), [ch.bars, minutes]);
  const tf = TFS.find((t) => t.m === minutes)?.label ?? "5m";

  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setFull(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [full]);

  const btn = (on: boolean) => `rounded-md px-2 py-1 text-[13px] transition-colors ${on ? "bg-f-pn2 font-semibold text-f-tx" : "text-f-mu hover:bg-f-pn2 hover:text-f-tx"}`;
  return (
    <div className={full ? "fixed inset-0 z-[80] flex flex-col bg-f-bg" : "flex h-full min-h-0 flex-col"} data-testid="option-pane">
      <div className="fno-noscroll flex flex-none items-center gap-1 overflow-x-auto border-b border-f-ln px-3 py-1.5">
        <b className="mr-1 shrink-0 text-sm">
          NIFTY {f0(tab.strike)} <span className={tab.side === "ce" ? "text-f-ce" : "text-f-pe"}>{sideLabel(tab.side)}</span>
        </b>
        <span className="mr-2 shrink-0 text-xs text-f-mu">{expiryLong(snap.expiries.find((e) => e.date === tab.expiry) ?? { date: tab.expiry, days: 0, monthly: false })}</span>
        <span className="mx-1 h-5 w-px shrink-0 bg-f-ln" />
        {TFS.map((t) => (
          <button key={t.m} type="button" aria-pressed={minutes === t.m} onClick={() => setMinutes(t.m)} className={btn(minutes === t.m)}>
            {t.label}
          </button>
        ))}
        <span className="mx-1 h-5 w-px shrink-0 bg-f-ln" />
        <button type="button" aria-pressed={!asLine} title="Candles" aria-label="Candles" onClick={() => setAsLine(false)} className={btn(!asLine)}>
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden>
            <path d="M7 3h1v3h2v10H8v5H7v-5H5V6h2zM16 5h1v4h2v8h-2v4h-1v-4h-2V9h2z" />
          </svg>
        </button>
        <button type="button" aria-pressed={asLine} title="Line" aria-label="Line" onClick={() => setAsLine(true)} className={btn(asLine)}>
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
            <path d="m3 17 6-6 4 4 8-8" />
          </svg>
        </button>
        <span className="ml-auto" />
        <LowerPicker value={lowerKey} onChange={setLowerKey} />
        <button
          type="button"
          onClick={() => setFull(!full)}
          title={full ? "Exit full screen (Esc)" : "Full screen"}
          aria-label={full ? "Exit full screen" : "Full screen"}
          aria-pressed={full}
          className="ml-1 grid h-8 w-8 shrink-0 place-items-center rounded-md text-f-mu hover:bg-f-pn2 hover:text-f-tx"
        >
          <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
            {full ? <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /> : <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />}
          </svg>
        </button>
      </div>
      {!bar && found && (
        <div className="flex-none px-4 pt-2">
          <OptionStats q={found.q} oi={oiChange(found.q, prevOi)} />
        </div>
      )}
      <div className="relative min-h-0 flex-1 p-1.5">
        {ch.error && !ch.data ? (
          <p className="mt-16 text-center text-sm text-red-400">{(ch.error as Error).message}</p>
        ) : (
          <FnoChart key={`${tab.token}-${minutes}`} bars={bars} name={`${f0(tab.strike)} ${sideLabel(tab.side)}`} digits={2} lower={lower} tf={tf} asLine={asLine} compactLegend={!bar} marks={marks} levels={levels} />
        )}
        {!ch.data && !ch.error && <ChartWait />}
        {bar && found && (
          <div className="pointer-events-none absolute left-4 top-8 z-10">
            <OptionStats q={found.q} oi={oiChange(found.q, prevOi)} />
          </div>
        )}
      </div>
      {bar && (
        <div className="flex flex-none items-center gap-2.5 border-t border-f-ln px-3 py-2">
        <span className="font-fmono text-[13px] tabular-nums">1 lot · {snap.lot_size}</span>
        {found && <span className="font-fmono text-xs tabular-nums text-f-mu">≈ ₹{f0(Number(found.q.ltp) * snap.lot_size)}</span>}
        <span className="ml-auto" />
        <TradeButtons onBuy={() => onTrade("buy")} onSell={() => onTrade("sell")} />
        </div>
      )}
    </div>
  );
}

const TFS = [
  { m: 5, label: "5m" },
  { m: 15, label: "15m" },
  { m: 30, label: "30m" },
  { m: 60, label: "1h" },
];
