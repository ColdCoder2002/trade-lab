"use client";

/** Top of the Markets home: the big Nifty number, how many Nifty 50 stocks rose / fell
 * (tap for the list) and the day's Nifty line. */

import { motion } from "motion/react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { LivePrice } from "@/components/common/price";
import { Sheet, pctText, tone } from "@/components/paper/ink";
import type { ApiCandle, HeatCell, Quote } from "@/lib/api";
import type { DayEvent } from "@/lib/story";
import { money, signed } from "@/lib/format";

/** Counts up from 96% of the value once, then follows live ticks with a flash. */
export function HeroNumber({ value }: { value: string }) {
  const target = Number(value);
  const [shown, setShown] = useState<number | null>(null);
  const done = useRef(false);
  useEffect(() => {
    if (done.current || !target) return;
    done.current = true;
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const from = target * 0.96;
    const start = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const k = still ? 1 : Math.min(1, (now - start) / 1100);
      setShown(k < 1 ? from + (target - from) * (1 - (1 - k) ** 3) : null);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    // a live tick during the count-up ends it: show the live price, never a value in between
    return () => {
      cancelAnimationFrame(raf);
      setShown(null);
    };
  }, [target]);
  if (shown !== null) return <span className="font-num">{money(shown)}</span>;
  return <LivePrice value={value} className="-mx-1 font-num" />;
}

/** "+165.01 (+0.63%)" with a highlighter stroke behind it. */
export function DayChange({ q, className = "" }: { q: Quote; className?: string }) {
  return (
    <span className={`font-num ${tone(q.change_pct)} ${className}`}>
      <span className="bg-[linear-gradient(transparent_55%,rgb(232_176_75/0.32)_55%)] px-0.5">
        {signed(q.change)} ({pctText(q.change_pct)})
      </span>
    </span>
  );
}

function StockRow({ c }: { c: HeatCell }) {
  return (
    <Link
      href={`/stock/${encodeURIComponent(c.symbol)}`}
      className="grid grid-cols-[1fr_auto_64px] items-baseline gap-2 border-b border-ink-line py-1.5 text-[13px] hover:bg-ink-raised"
    >
      <span className="truncate font-medium">{c.symbol}</span>
      <span className="font-num text-ink-dim">{money(c.ltp)}</span>
      <span className={`text-right font-num ${tone(c.change_pct)}`}>{pctText(c.change_pct)}</span>
    </Link>
  );
}

function split(cells: HeatCell[]) {
  const up = cells.filter((c) => Number(c.change_pct) >= 0).sort((a, b) => Number(b.change_pct) - Number(a.change_pct));
  const down = cells.filter((c) => Number(c.change_pct) < 0).sort((a, b) => Number(a.change_pct) - Number(b.change_pct));
  return { up, down };
}

/** Green / red bar of rising vs falling Nifty 50 stocks; the labels open the list. */
export function Breadth({ cells, onOpen, open }: { cells: HeatCell[]; onOpen: () => void; open: boolean }) {
  const { up, down } = split(cells);
  if (cells.length === 0) return null;
  return (
    <button type="button" onClick={onOpen} aria-expanded={open} aria-label={`${up.length} rising, ${down.length} falling: show the stocks`} className="block w-full text-left">
      <span className="flex h-2 gap-0.5 overflow-hidden rounded-full">
        <motion.span className="block h-full bg-ink-up" style={{ flex: up.length, originX: 0 }} initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.8, ease: [0.2, 0.7, 0.2, 1] }} />
        <motion.span className="block h-full bg-ink-down" style={{ flex: down.length, originX: 1 }} initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.8, delay: 0.15, ease: [0.2, 0.7, 0.2, 1] }} />
      </span>
      <span className="mt-1.5 flex justify-between text-xs">
        <span className="text-ink-up underline decoration-dotted underline-offset-[3px]">{up.length} rising ›</span>
        <span className="text-ink-down underline decoration-dotted underline-offset-[3px]">{down.length} falling ›</span>
      </span>
    </button>
  );
}

/** Desktop: the rising / falling stocks under the hero. */
export function BreadthPanel({ cells }: { cells: HeatCell[] }) {
  const { up, down } = split(cells);
  return (
    <motion.section
      aria-label="Rising and falling stocks"
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      className="mt-4 grid grid-cols-[3fr_2fr] gap-8 rounded-[10px] border border-ink-line bg-ink-surface px-5 py-4"
    >
      <div>
        <p className="mb-1.5 font-num text-[11px] uppercase tracking-[0.08em] text-ink-up">{up.length} rising</p>
        <div className="grid grid-cols-3 gap-x-6">{up.map((c) => <StockRow key={c.symbol} c={c} />)}</div>
      </div>
      <div>
        <p className="mb-1.5 font-num text-[11px] uppercase tracking-[0.08em] text-ink-down">{down.length} falling</p>
        <div className="grid grid-cols-2 gap-x-6">{down.map((c) => <StockRow key={c.symbol} c={c} />)}</div>
      </div>
    </motion.section>
  );
}

/** Phone: the same list in a sheet with Rising / Falling tabs. */
export function BreadthSheet({ cells, open, onClose }: { cells: HeatCell[]; open: boolean; onClose: () => void }) {
  const { up, down } = split(cells);
  const [tab, setTab] = useState<"up" | "down">("up");
  const rows = tab === "up" ? up : down;
  return (
    <Sheet open={open} onClose={onClose} label="Rising and falling stocks">
      <div className="mb-2 flex gap-5 border-b border-ink-line text-[13px]">
        {(["up", "down"] as const).map((t) => (
          <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)} className={`-mb-px border-b-2 py-2 ${tab === t ? "border-ink-text text-ink-text" : "border-transparent text-ink-muted"}`}>
            {t === "up" ? `${up.length} rising` : `${down.length} falling`}
          </button>
        ))}
      </div>
      {rows.map((c) => (
        <StockRow key={c.symbol} c={c} />
      ))}
    </Sheet>
  );
}

const TIMES = ["09:15", "11:00", "12:30", "14:00", "15:30"];

/** The day's Nifty 50 line (5-minute closes) drawn left to right, over a dashed previous close. */
export function NiftyLine({ candles, prev, ltp, live, height, events = [] }: { candles: ApiCandle[]; prev: number; ltp?: string; live: boolean; height: number; events?: DayEvent[] }) {
  const closes = candles.map((c) => Number(c.c));
  if (ltp && live && closes.length > 0) closes[closes.length - 1] = Number(ltp);
  if (closes.length < 2) return <div style={{ height }} className="animate-pulse rounded-md bg-ink-soft/40" />;
  const W = 1000;
  const lo = Math.min(...closes, prev || Infinity);
  const hi = Math.max(...closes, prev || -Infinity);
  const span = hi - lo || 1;
  const y = (v: number) => 6 + (1 - (v - lo) / span) * (height - 12);
  // a full session has 75 five-minute bars; a live day fills from the left
  const x = (i: number) => (i / Math.max(74, closes.length - 1)) * W;
  const d = closes.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join("");
  const last = closes[closes.length - 1]!;
  const color = last >= prev ? "var(--ink-up)" : "var(--ink-down)";
  const end = x(closes.length - 1);
  return (
    <figure aria-label="Nifty 50 today" className="relative">
      <svg viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none" className="block w-full overflow-visible" style={{ height }}>
        {prev > 0 && <line x1={0} x2={W} y1={y(prev)} y2={y(prev)} stroke="var(--ink-bar)" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />}
        <motion.path d={`${d}L${end} ${height}L0 ${height}Z`} fill={color} initial={{ opacity: 0 }} animate={{ opacity: 0.09 }} transition={{ delay: 1.1, duration: 0.8 }} />
        <motion.path d={d} fill="none" stroke={color} strokeWidth={1.6} vectorEffect="non-scaling-stroke" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.5, ease: [0.4, 0, 0.2, 1], delay: 0.15 }} />
      </svg>
      {events.map((e, k) => (
        <motion.span
          key={`${e.i}-${k}`}
          aria-hidden
          className="absolute grid h-[18px] w-[18px] -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-[1.5px] border-ink-warn bg-ink-bg font-num text-[10px] font-semibold text-ink-warn"
          style={{ left: `${(x(e.i) / W) * 100}%`, top: y(closes[e.i] ?? last) }}
          initial={{ scale: 0 }}
          animate={{ scale: 1 }}
          transition={{ type: "spring", stiffness: 500, damping: 14, delay: 1.5 + k * 0.22 }}
        >
          {k + 1}
        </motion.span>
      ))}
      <figcaption className="mt-1.5 flex justify-between font-num text-[11px] text-ink-faint">
        {TIMES.map((t) => (
          <span key={t}>{t}</span>
        ))}
      </figcaption>
    </figure>
  );
}

/** What happened at each numbered dot: columns on desktop, a sideways row on phones. */
export function DayEvents({ events, desktop }: { events: DayEvent[]; desktop: boolean }) {
  if (events.length === 0) return null;
  return (
    <ol aria-label="The day so far" className={desktop ? "grid gap-2.5 text-xs text-ink-muted" : "-mx-4 flex gap-3.5 overflow-x-auto px-4 text-xs text-ink-muted"} style={desktop ? { gridTemplateColumns: `repeat(${events.length}, minmax(0, 1fr))` } : undefined}>
      {events.map((e, k) => (
        <motion.li key={`${e.i}-${k}`} className={desktop ? "" : "w-32 shrink-0"} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 1.5 + k * 0.22 }}>
          <b className="font-num text-ink-warn">{k + 1}</b> <span className="font-num">{e.time}</span>
          <br />
          {e.text}
        </motion.li>
      ))}
    </ol>
  );
}

/** A short handwritten note in amber, slightly tilted. */
export function Note({ text, size = 24, tilt = -2, className = "" }: { text: string | null; size?: number; tilt?: number; className?: string }) {
  if (!text) return null;
  return (
    <motion.span
      className={`inline-block font-hand font-bold leading-none text-ink-warn ${className}`}
      style={{ fontSize: size, rotate: tilt }}
      initial={{ opacity: 0, x: -6 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ delay: 1.1, duration: 0.5 }}
    >
      {text}
    </motion.span>
  );
}
