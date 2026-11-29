"use client";

/** Candlestick patterns on the pro chart (daily candles): a menu (Off · All · Bullish · Bearish ·
 * Neutral, remembered), the marks (▲ bullish under the candle, ▼ bearish above, ● neutral) and a
 * card when a marked candle is clicked: name, meaning, the Lab rule's entry / stop / target, how
 * it ended and the next 10 days. Re-attaches when the chart rebuilds its price series. */

import { useQuery } from "@tanstack/react-query";
import { createSeriesMarkers, type IChartApi, type ISeriesApi, type ISeriesMarkersPluginApi, type MouseEventParams, type SeriesType, type Time, type UTCTimestamp } from "lightweight-charts";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";

import { chartTime } from "@/components/chart/chart-theme";
import { endpoints } from "@/lib/api";
import { date, moveTone, notTakenReason, pct } from "@/lib/patterns/format";
import { filterMarks, MARK_FILTER_KEY, MARK_FILTERS, readMarkFilter, resultText, type MarkFilter } from "@/lib/patterns/mark-card";
import type { PatternInfo, PatternMark } from "@/lib/patterns/types";
import { initials, outcomeTone, SIDE_COLOR, SIDE_LABEL } from "@/lib/patterns/view";

type Props = {
  symbol: string;
  seriesRef: RefObject<ISeriesApi<SeriesType> | null>;
  chartRef: RefObject<IChartApi | null>;
  drawing: boolean; // a drawing tool is active: clicks belong to it
  interval?: string; // the chart's timeframe (marks on its own candles; a record on daily only)
};

function loadMode(): MarkFilter {
  try {
    return readMarkFilter(window.localStorage.getItem(MARK_FILTER_KEY));
  } catch {
    return "off";
  }
}

export function PatternLayer({ symbol, seriesRef, chartRef, drawing, interval = "1d" }: Props) {
  const [mode, setMode] = useState<MarkFilter>(loadMode);
  const [menu, setMenu] = useState(false);
  const [card, setCard] = useState<PatternMark[] | null>(null);
  const q = useQuery({ queryKey: ["pattern-marks", symbol, interval], queryFn: () => endpoints.patternMarks(symbol, interval), staleTime: 10 * 60_000, enabled: mode !== "off" });
  const cat = useQuery({ queryKey: ["patterns"], queryFn: endpoints.patterns, staleTime: Infinity, enabled: card !== null });
  const info = useMemo(() => new Map((cat.data ?? []).map((p) => [p.id, p])), [cat.data]);
  const shown = useMemo(() => filterMarks(q.data ?? [], mode), [q.data, mode]);
  const shownRef = useRef(shown);
  const drawingRef = useRef(drawing);
  useEffect(() => {
    shownRef.current = shown;
    drawingRef.current = drawing;
  });

  const choose = (m: MarkFilter) => {
    setMode(m);
    setMenu(false);
    setCard(null);
    try {
      window.localStorage.setItem(MARK_FILTER_KEY, m);
    } catch {
      // not remembered; the choice still applies now
    }
  };

  useEffect(() => {
    let plugin: ISeriesMarkersPluginApi<Time> | null = null;
    let owner: ISeriesApi<SeriesType> | null = null;
    let clicks: IChartApi | null = null;
    let painted: unknown = null;
    let raf = 0;
    const onClick = (p: MouseEventParams<Time>) => {
      if (drawingRef.current) return;
      const at = p.time === undefined ? [] : shownRef.current.filter((m) => chartTime(m.t) === Number(p.time));
      setCard(at.length ? at : null);
    };
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const c = chartRef.current;
      if (c !== clicks) {
        clicks?.unsubscribeClick(onClick);
        c?.subscribeClick(onClick);
        clicks = c;
      }
      const s = seriesRef.current;
      if (s !== owner) {
        plugin = null;
        owner = s;
        painted = null;
      }
      const d = shownRef.current;
      if (!s || painted === d) return;
      plugin ??= createSeriesMarkers(s, []);
      plugin.setMarkers(
        d.map((m) => ({
          time: chartTime(m.t) as UTCTimestamp,
          position: m.side === "bull" ? ("belowBar" as const) : m.side === "bear" ? ("aboveBar" as const) : ("inBar" as const),
          color: SIDE_COLOR[m.side],
          shape: m.side === "bull" ? ("arrowUp" as const) : m.side === "bear" ? ("arrowDown" as const) : ("circle" as const),
          text: initials(m.name),
        })),
      );
      painted = d;
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      clicks?.unsubscribeClick(onClick);
      try {
        plugin?.detach();
      } catch {
        // The series is already gone.
      }
    };
  }, [chartRef, seriesRef]);

  const label = MARK_FILTERS.find(([v]) => v === mode)?.[1] ?? "Off";
  return (
    <>
      {card && <MarkCard symbol={symbol} marks={card} info={info} onClose={() => setCard(null)} />}
      <div className="absolute bottom-10 left-3 z-10">
        {menu && (
          <div role="menu" aria-label="Show candlestick patterns" className="absolute bottom-full left-0 mb-1.5 w-36 overflow-hidden rounded-xl border border-zinc-700 bg-zinc-900/95 py-1 shadow-2xl backdrop-blur">
            {MARK_FILTERS.map(([v, text]) => (
              <button key={v} type="button" role="menuitemradio" aria-checked={mode === v} onClick={() => choose(v)} className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-xs ${mode === v ? "text-violet-200" : "text-zinc-300 hover:bg-zinc-800"}`}>
                {text}
                {mode === v && <span aria-hidden>✓</span>}
              </button>
            ))}
          </div>
        )}
        <button
          type="button"
          onClick={() => setMenu((v) => !v)}
          aria-haspopup="menu"
          aria-expanded={menu}
          aria-pressed={mode !== "off"}
          title="Mark candlestick patterns"
          className={`rounded-full border px-2.5 py-1 text-xs ${mode !== "off" ? "border-violet-400/60 bg-violet-500/20 text-violet-200" : "border-zinc-700 bg-zinc-900/90 text-zinc-300 hover:text-white"}`}
        >
          🕯 Patterns{mode !== "off" ? ` · ${label}` : ""}
        </button>
      </div>
    </>
  );
}

function MarkCard({ symbol, marks, info, onClose }: { symbol: string; marks: PatternMark[]; info: Map<string, PatternInfo>; onClose: () => void }) {
  return (
    <div role="dialog" aria-label={`Patterns on ${date(marks[0].t)}`} data-testid="pattern-card" className="absolute left-3 top-3 z-20 max-h-[75%] w-[min(22rem,calc(100%-1.5rem))] overflow-y-auto rounded-2xl border border-zinc-700 bg-zinc-950/95 p-3 text-xs shadow-2xl backdrop-blur">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Formed {date(marks[0].t)}</p>
        <button type="button" onClick={onClose} aria-label="Close" className="grid h-7 w-7 place-items-center rounded-full text-zinc-400 hover:bg-zinc-800 hover:text-white">
          ✕
        </button>
      </div>
      <ul className="mt-1 divide-y divide-zinc-800">
        {marks.map((m) => {
          const t = m.trade;
          return (
            <li key={m.pattern} className="space-y-1.5 py-2.5">
              <p className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-zinc-100">{m.name}</span>
                <span className="rounded-full px-2 py-0.5 text-[11px] font-medium" style={{ background: `${SIDE_COLOR[m.side]}22`, color: SIDE_COLOR[m.side] }}>
                  {SIDE_LABEL[m.side]}
                </span>
              </p>
              {info.get(m.pattern)?.about && <p className="text-zinc-400">{info.get(m.pattern)?.about}</p>}
              {m.record === false ? (
                <p className="text-amber-300/90">No track record on this timeframe: patterns are tested and traded on daily candles only.</p>
              ) : t ? (
                <>
                  <p className="tabular-nums text-zinc-300">
                    Entry ₹{t.entry.toFixed(2)} · Stop-loss ₹{t.stop?.toFixed(2) ?? "—"} · Target ₹{t.target?.toFixed(2) ?? "—"}
                  </p>
                  <p className={outcomeTone(t.outcome, t.ret)}>{resultText(t)}</p>
                </>
              ) : (
                <p className="text-zinc-400">No trade: {notTakenReason({ skipped: m.skipped ?? null, target_gap: m.target_gap }, 1.5)}</p>
              )}
              {m.after !== undefined && m.after !== null && (
                <p className={moveTone(m.side, m.after)}>
                  Next 10 {m.record === false ? "candles" : "days"}: {m.after > 0 ? "▲" : m.after < 0 ? "▼" : ""} {pct(m.after)}
                </p>
              )}
              <Link href={`/backtest/patterns?symbol=${encodeURIComponent(symbol)}&pattern=${m.pattern}`} className="inline-block text-sky-300 hover:text-sky-200">
                Open in Pattern Lab →
              </Link>
            </li>
          );
        })}
      </ul>
      <p className="mt-1 text-[10px] text-zinc-500">Rule B1 (the Telegram one): buy when the price crosses the pattern&apos;s high within 2 days, SL just under its low, target 2R or the last swing high (at least 1.5R), 15 days at most. Bullish patterns only; results after charges.</p>
    </div>
  );
}
