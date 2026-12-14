"use client";

/** Markets home sections under the Nifty line: index strip, sectors, movers, the latest
 * ★ patterns, and (desktop only) the paper portfolio and the first watchlist. */

import { useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import Link from "next/link";
import { useState, type ReactNode } from "react";

import { LivePrice, Skeleton } from "@/components/common/price";
import { Note } from "@/components/markets/home-pulse";
import { pctText, tone } from "@/components/paper/ink";
import { PAPER_KEY, useLivePaper } from "@/components/paper/use-paper";
import { useActive, useQuotes, useStreamWindow } from "@/hooks/live";
import { useLiveMovers } from "@/hooks/use-live-movers";
import { endpoints, hrefFor, type Quote } from "@/lib/api";
import { money, rupees } from "@/lib/format";
import { pick, UNIVERSES, type MoverTab, type Universe } from "@/lib/movers";
import { patternNote } from "@/lib/story";
import { MODE } from "@/lib/relay/packet";

export const rise = {
  hidden: { opacity: 0, y: 12 },
  show: { opacity: 1, y: 0, transition: { duration: 0.5, ease: [0.2, 0.7, 0.2, 1] as const } },
};

const head = "font-num text-[11px] font-medium uppercase tracking-[0.08em] text-ink-muted";
const more = "tap border-b border-ink-bar text-xs text-ink-muted hover:text-ink-text";

/** Titled card; `label` names the region for screen readers when the title has symbols. */
export function Box({ title, label, link, children, className = "" }: { title: string; label?: string; link?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <motion.section variants={rise} aria-label={label ?? title} className={`rounded-[10px] border border-ink-line bg-ink-surface px-[18px] py-4 ${className}`}>
      <div className="mb-2.5 flex items-baseline justify-between gap-3">
        <h2 className={head}>{title}</h2>
        {link}
      </div>
      {children}
    </motion.section>
  );
}

/** Desktop: six indices side by side, joined by hairlines. */
export function IndexStrip({ list }: { list: Quote[] }) {
  return (
    <motion.div variants={rise} className="grid grid-cols-6 gap-px overflow-hidden rounded-[10px] border border-ink-line bg-ink-line">
      {list.map((q) => (
        <Link key={q.symbol} href={hrefFor(q)} className="bg-ink-surface px-3.5 py-3 hover:bg-ink-raised">
          <span className="block truncate text-xs text-ink-muted">{q.name}</span>
          <LivePrice value={q.ltp} className="-mx-1 my-0.5 block font-num text-[17px]" />
          <span className={`font-num text-[13px] ${tone(q.change_pct)}`}>{pctText(q.change_pct)}</span>
        </Link>
      ))}
    </motion.div>
  );
}

/** Phone: the same indices as a sideways row. */
export function IndexChips({ list }: { list: Quote[] }) {
  return (
    <motion.div variants={rise} className="-mx-4 flex gap-2 overflow-x-auto px-4">
      {list.map((q) => (
        <Link key={q.symbol} href={hrefFor(q)} className="min-w-[124px] shrink-0 rounded-md border border-ink-line bg-ink-surface px-2.5 py-2">
          <span className="block truncate text-[11px] text-ink-muted">{q.name}</span>
          <span className="block font-num text-sm">{money(q.ltp)}</span>
          <span className={`font-num text-xs ${tone(q.change_pct)}`}>{pctText(q.change_pct)}</span>
        </Link>
      ))}
    </motion.div>
  );
}

/** Sector indices as bars growing left (down) or right (up) from a centre line. */
export function SectorBars({ sectors, loading }: { sectors: Quote[]; loading: boolean }) {
  if (loading) return <Skeleton className="h-64" />;
  const max = Math.max(1, ...sectors.map((s) => Math.abs(Number(s.change_pct))));
  return (
    <ul>
      {sectors.map((s, i) => {
        const pct = Number(s.change_pct);
        const w = `${(Math.abs(pct) / max) * 100}%`;
        const bar = (side: "up" | "down") => (
          <motion.span
            className={`block h-full ${side === "up" ? "bg-ink-up" : "bg-ink-down"}`}
            style={{ width: w, originX: side === "up" ? 0 : 1 }}
            initial={{ scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={{ duration: 0.8, delay: 0.3 + i * 0.045, ease: [0.2, 0.7, 0.2, 1] }}
          />
        );
        return (
          <li key={s.symbol}>
            <Link href={`/index/${s.symbol}`} className="group grid grid-cols-[96px_1fr_62px] items-center gap-2.5 py-[5px] text-[13px]">
              <span className="truncate text-ink-dim group-hover:text-ink-text">{s.name.replace(/^Nifty /, "")}</span>
              <span className="grid h-2 grid-cols-2 overflow-hidden rounded-sm bg-ink-soft">
                <span className="flex justify-end border-r border-ink-bar">{pct < 0 && bar("down")}</span>
                <span>{pct >= 0 && bar("up")}</span>
              </span>
              <span className={`text-right font-num ${tone(pct)}`}>{pctText(pct)}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

const MOVER_TABS: { id: MoverTab; label: string; all: string }[] = [
  { id: "gainers", label: "Gainers", all: "gainers" },
  { id: "losers", label: "Losers", all: "losers" },
  { id: "volume", label: "Most active", all: "most active" },
];

export function TopMovers({ rows: count = 5 }: { rows?: number }) {
  const [tab, setTab] = useState<MoverTab>("gainers");
  const [universe, setUniverse] = useState<Universe>("large");
  const q = useLiveMovers(universe, tab, MODE.ltp);
  const rows = pick(q.rows, tab).slice(0, count);
  const label = MOVER_TABS.find((t) => t.id === tab)?.all ?? tab;
  return (
    <Box
      title="Movers"
      label="Top movers"
      link={
        <select aria-label="Market cap" value={universe} onChange={(e) => setUniverse(e.target.value as Universe)} className="bg-transparent text-xs text-ink-muted outline-none">
          {UNIVERSES.map((u) => (
            <option key={u.id} value={u.id} className="bg-ink-surface">
              {u.label}
            </option>
          ))}
        </select>
      }
    >
      <div className="mb-1 flex gap-4 border-b border-ink-line text-[13px]">
        {MOVER_TABS.map((t) => (
          <button key={t.id} type="button" aria-pressed={tab === t.id} onClick={() => setTab(t.id)} className={`-mb-px border-b-2 py-2 ${tab === t.id ? "border-ink-text text-ink-text" : "border-transparent text-ink-muted hover:text-ink-text"}`}>
            {t.label}
          </button>
        ))}
      </div>
      {q.isLoading && <Skeleton className="h-48" />}
      {!q.isLoading && rows.length === 0 && <p className="py-6 text-center text-sm text-ink-muted">{q.error ? (q.error as Error).message : "Nothing here right now."}</p>}
      <ul>
        {rows.map((m) => (
          <li key={m.symbol}>
            <Link href={`/stock/${encodeURIComponent(m.symbol)}`} className="grid grid-cols-[1fr_auto_66px] items-baseline gap-2.5 border-b border-ink-line py-2 text-[13px] hover:bg-ink-raised">
              <span className="min-w-0 truncate">
                <span className="font-medium">{m.symbol}</span> <span className="text-xs text-ink-faint">{m.name}</span>
              </span>
              <LivePrice value={m.ltp} className="font-num" />
              <span className={`text-right font-num ${tone(m.change_pct)}`}>{pctText(m.change_pct)}</span>
            </Link>
          </li>
        ))}
      </ul>
      <a href={`/movers?u=${universe}&tab=${tab}`} target="_blank" rel="noopener" className={`mt-3 inline-block ${more}`}>
        See all {label} ↗
      </a>
    </Box>
  );
}

const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

/** The ★ signals from the latest scan, best rank first. */
export function TopPatterns({ rows: count = 5 }: { rows?: number }) {
  const q = useQuery({ queryKey: ["pattern-journal"], queryFn: endpoints.patternJournal, staleTime: 5 * 60_000 });
  const signals = q.data?.signals ?? [];
  const latest = signals.reduce((a, s) => (s.formed > a ? s.formed : a), "");
  const rows = signals
    .filter((s) => s.formed === latest)
    .sort((a, b) => a.rank - b.rank || b.edge_win - a.edge_win)
    .slice(0, count);
  return (
    <Box
      title={latest ? `★ patterns · ${day(latest)}` : "★ patterns"}
      label="Top patterns"
      link={
        <Link href="/patterns" className={more}>
          All
        </Link>
      }
    >
      {q.isLoading && <Skeleton className="h-40" />}
      {!q.isLoading && rows.length === 0 && <p className="py-4 text-sm text-ink-muted">No ★ patterns in the latest scan.</p>}
      <ul>
        {rows.map((s) => (
          <li key={s.id}>
            <Link href={`/stock/${encodeURIComponent(s.symbol)}`} className="grid grid-cols-[30px_1fr_auto] items-baseline gap-2.5 border-b border-ink-line py-2 text-[13px] hover:bg-ink-raised">
              <span className="font-num text-[11px] font-semibold text-ink-warn">★{s.rank}</span>
              <span className="min-w-0 truncate">
                <span className="font-medium">{s.symbol}</span> <span className="text-ink-muted">{s.pattern_name}</span>
              </span>
              <span className="font-num text-ink-dim" title={`${s.edge_trades} past trades`}>
                {s.edge_win.toFixed(0)}% won
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <Note text={patternNote(rows)} size={20} tilt={-1.5} className="mt-2.5" />
    </Box>
  );
}

export function Investments() {
  const active = useActive();
  const stream = useStreamWindow();
  const q = useQuery({ queryKey: PAPER_KEY, queryFn: endpoints.paperSync, refetchInterval: active ? 60_000 : false });
  const h = useLivePaper(q.data, stream)?.holdings ?? [];
  const invested = h.reduce((a, x) => a + Number(x.invested), 0);
  const value = h.reduce((a, x) => a + Number(x.value ?? x.invested), 0);
  const today = h.reduce((a, x) => a + Number(x.day_change), 0);
  const total = value - invested;
  const cell = (label: string, body: ReactNode) => (
    <div>
      <p className="text-[11px] text-ink-muted">{label}</p>
      {body}
    </div>
  );
  return (
    <Box
      title="Your investments"
      link={
        <Link href="/paper" className={more}>
          Paper
        </Link>
      }
    >
      {q.isLoading ? (
        <Skeleton className="h-24" />
      ) : h.length === 0 ? (
        <p className="text-sm text-ink-muted">No paper holdings yet.</p>
      ) : (
        <div className="grid grid-cols-2 gap-x-3 gap-y-3.5">
          {cell("Current", <p className="font-num text-[17px]">{rupees(value)}</p>)}
          {cell("Invested", <p className="font-num text-[17px]">{rupees(invested)}</p>)}
          {cell(
            "Total P&L",
            <p className={`font-num text-[15px] ${tone(total)}`}>
              {rupees(total, true)} {invested ? `(${pctText((total / invested) * 100)})` : ""}
            </p>,
          )}
          {cell("Today", <p className={`font-num text-[15px] ${tone(today)}`}>{rupees(today, true)}</p>)}
        </div>
      )}
    </Box>
  );
}

export function WatchlistCard() {
  const lists = useQuery({ queryKey: ["watchlists"], queryFn: endpoints.watchlists, staleTime: 30_000 });
  const first = lists.data?.[0];
  const symbols = (first?.symbols ?? []).slice(0, 6);
  const quotes = useQuotes(symbols, 5000, symbols.length > 0);
  const by = new Map<string, Quote>((quotes.data?.quotes ?? []).map((q) => [q.symbol, q]));
  return (
    <Box
      title={first?.name ?? "Watchlist"}
      label="Watchlist"
      link={
        <Link href="/watchlist" className={more}>
          Edit
        </Link>
      }
    >
      {lists.isLoading && <Skeleton className="h-40" />}
      {!lists.isLoading && symbols.length === 0 && <p className="text-sm text-ink-muted">Add stocks to a watchlist to see them here.</p>}
      <ul>
        {symbols.map((s) => {
          const q = by.get(s);
          return (
            <li key={s}>
              <Link href={`/stock/${encodeURIComponent(s)}`} className="grid grid-cols-[1fr_auto_64px] items-baseline gap-2 border-b border-ink-line py-2 text-[13px] hover:bg-ink-raised">
                <span className="truncate font-medium">{s}</span>
                {q ? <LivePrice value={q.ltp} className="font-num" /> : <span className="text-ink-faint">—</span>}
                <span className={`text-right font-num ${q ? tone(q.change_pct) : ""}`}>{q ? pctText(q.change_pct) : ""}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </Box>
  );
}
