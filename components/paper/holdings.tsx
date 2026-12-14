"use client";

/** Delivery holdings. Desktop: a table with a summary column. Phone: a broker-style card, a
 * list and a detail sheet per stock. Same data, two layouts. */

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useMemo, useState } from "react";

import { useDesktop } from "@/hooks/use-desktop";
import { btn, btnDanger, btnSolid, card, chip, pctText, Sheet, tone } from "@/components/paper/ink";
import { useAction } from "@/components/paper/sections";
import { useTicket } from "@/components/paper/ticket-provider";
import { MASK } from "@/components/paper/use-hide";
import { endpoints, type Interval, type Range } from "@/lib/api";
import { money, rupees } from "@/lib/format";
import { lastSession, nextMode, sortHoldings, sparkPath, summarize, SORTS, VALUE_MODES, type SortKey, type ValueMode } from "@/lib/paper/portfolio";
import { share } from "@/lib/paper/view";
import type { Holding } from "@/lib/paper/types";

type Props = { rows: Holding[]; hidden: boolean; onHide: () => void; empty: React.ReactNode };

const dayPct = (h: Holding) => (h.prev_close && Number(h.prev_close) ? ((Number(h.ltp ?? h.prev_close) - Number(h.prev_close)) / Number(h.prev_close)) * 100 : 0);

export function Holdings(props: Props) {
  const desktop = useDesktop();
  if (!props.rows.length) return <>{props.empty}</>;
  return desktop ? <DesktopHoldings {...props} /> : <PhoneHoldings {...props} />;
}

/* ---------- desktop ---------- */

const COLS = "grid grid-cols-[minmax(0,2fr)_120px_minmax(0,1fr)_minmax(0,1.1fr)_minmax(0,1.4fr)_228px] items-center gap-3";

function DesktopHoldings({ rows, hidden, onHide }: Props) {
  const [sort, setSort] = useState<SortKey>("value");
  const [all, setAll] = useState(false);
  const s = useMemo(() => summarize(rows), [rows]);
  const sorted = useMemo(() => sortHoldings(rows, sort), [rows, sort]);
  const shown = all ? sorted : sorted.slice(0, 8);
  const maxPct = Math.max(1, ...rows.map((h) => Math.abs(Number(h.pnl_pct))));
  const amt = (v: string, signed = false) => (hidden ? MASK : rupees(v, signed));
  const byValue = useMemo(() => sortHoldings(rows, "value"), [rows]);
  const top = byValue.slice(0, 5);
  const restValue = byValue.slice(5).reduce((t, h) => t + Number(h.value ?? h.invested), 0);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_300px] items-start gap-[18px]">
      <section aria-label="Holdings" className={`${card} overflow-hidden`}>
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-line px-4 py-3">
          <span className="font-semibold">
            {rows.length} stock{rows.length === 1 ? "" : "s"}
          </span>
          <span className="flex-1" />
          {SORTS.map((o) => (
            <button key={o.id} type="button" aria-pressed={sort === o.id} onClick={() => setSort(o.id)} className={chip(sort === o.id)}>
              {o.label}
            </button>
          ))}
        </div>
        <div className={`${COLS} border-b border-ink-soft px-4 py-2 text-[11.5px] tracking-[0.03em] text-ink-faint`}>
          <span>STOCK</span>
          <span>TODAY</span>
          <span className="text-right">LTP</span>
          <span className="text-right">CURRENT / INVESTED</span>
          <span className="text-right">P&amp;L</span>
          <span />
        </div>
        {shown.map((h) => (
          <DesktopRow key={h.symbol} h={h} hidden={hidden} maxPct={maxPct} />
        ))}
        {sorted.length > 8 && (
          <button type="button" onClick={() => setAll(!all)} className="min-h-11 w-full border-t border-ink-line bg-ink-raised text-[13px] font-medium text-ink-dim hover:text-ink-text">
            {all ? "Show fewer" : `Show ${sorted.length - 8} more`}
          </button>
        )}
      </section>

      <aside className="flex flex-col gap-3.5">
        <div className={`${card} p-4`}>
          <div className="flex items-center justify-between">
            <span className="text-xs text-ink-muted">Holdings value</span>
            <button type="button" onClick={onHide} aria-label={hidden ? "Show amounts" : "Hide amounts"} aria-pressed={hidden} className="grid h-8 w-8 place-items-center rounded-md text-ink-muted hover:text-ink-text">
              <EyeIcon off={hidden} />
            </button>
          </div>
          <p aria-label="Holdings value" className="font-num text-[22px] font-semibold tabular-nums">
            {amt(s.value)}
          </p>
          <dl className="mt-3 grid grid-cols-[1fr_auto] gap-x-3 gap-y-2 text-[13px]">
            <dt className="text-ink-muted">Invested</dt>
            <dd className="text-right font-num tabular-nums">{amt(s.invested)}</dd>
            <dt className="text-ink-muted">Total returns</dt>
            <dd className={`text-right font-num tabular-nums ${hidden ? "" : tone(s.total)}`}>
              {amt(s.total, true)} <span className="text-xs">({pctText(s.totalPct)})</span>
            </dd>
            <dt className="text-ink-muted">1D returns</dt>
            <dd className={`text-right font-num tabular-nums ${hidden ? "" : tone(s.day)}`}>
              {amt(s.day, true)} <span className="text-xs">({pctText(s.dayPct)})</span>
            </dd>
          </dl>
        </div>
        <div className={`${card} p-4`}>
          <div className="flex justify-between text-xs text-ink-muted">
            <span>Where it sits</span>
            <span>of holdings</span>
          </div>
          <div className="mt-3 flex flex-col gap-2.5 text-[12.5px]">
            {top.map((h) => {
              const w = share(h.value ?? h.invested, s.value);
              return <Weight key={h.symbol} label={h.symbol} pct={w} max={share(top[0].value ?? top[0].invested, s.value)} />;
            })}
            {byValue.length > 5 && <Weight label={`${byValue.length - 5} others`} pct={share(String(restValue), s.value)} max="100" dim />}
          </div>
        </div>
        <Link href="/paper/analysis" className={`${card} flex min-h-12 items-center justify-between px-4 font-medium hover:border-ink-muted`}>
          Portfolio analysis <span aria-hidden>→</span>
        </Link>
      </aside>
    </div>
  );
}

function Weight({ label, pct, max, dim }: { label: string; pct: string; max: string; dim?: boolean }) {
  return (
    <div className={`grid grid-cols-[78px_1fr_44px] items-center gap-2 ${dim ? "text-ink-muted" : ""}`}>
      <span className="truncate">{label}</span>
      <span className="h-1.5 rounded-sm bg-ink-soft">
        <i className={`block h-1.5 rounded-sm ${dim ? "bg-ink-bar" : "bg-ink-text"}`} style={{ width: `${Math.min(100, (Number(pct) / Math.max(Number(max), 0.1)) * 100)}%` }} />
      </span>
      <span className="text-right font-num text-ink-muted">{pct}%</span>
    </div>
  );
}

const btnSell = "inline-flex min-h-9 items-center justify-center rounded-md bg-ink-down px-3 text-[13px] font-semibold text-[#fff] hover:opacity-90";

/** The whole holding sold at market (after hours: at the next open), after a Yes. */
function useSellAll(h: Holding) {
  const act = useAction();
  const [ask, setAsk] = useState(false);
  const sell = () => {
    setAsk(false);
    act(
      () => endpoints.paperExit(h.symbol, "CNC"),
      (o) => (o.status === "FILLED" ? `Sold ${o.qty} ${o.symbol} @ ${rupees(o.fill_price ?? "0")}` : `${o.symbol}: sell queued for the next open`),
    );
  };
  return { ask, setAsk, sell };
}

function DesktopRow({ h, hidden, maxPct }: { h: Holding; hidden: boolean; maxPct: number }) {
  const ticket = useTicket();
  const sellAll = useSellAll(h);
  const d = dayPct(h);
  const amt = (v: string, signed = false) => (hidden ? MASK : rupees(v, signed));
  return (
    <div className={`${COLS} group border-b border-ink-soft px-4 py-3 last:border-b-0 hover:bg-ink-raised`}>
      <Link href={`/stock/${h.symbol}`} className="min-w-0">
        <span className="block truncate font-semibold">{h.symbol}</span>
        <span className="block font-num text-xs text-ink-muted">
          {h.qty} × {money(h.avg)}
        </span>
      </Link>
      <Sparkline symbol={h.symbol} />
      <span className="text-right">
        <span className="block font-num tabular-nums">{h.ltp ? money(h.ltp) : "—"}</span>
        <span className={`block font-num text-xs ${tone(d)}`}>{pctText(d)}</span>
      </span>
      <span className="text-right">
        <span className="block font-num tabular-nums">{amt(h.value ?? h.invested)}</span>
        <span className="block font-num text-xs text-ink-faint">{amt(h.invested)}</span>
      </span>
      <span className="text-right">
        <span className={`block font-num font-semibold tabular-nums ${hidden ? "" : tone(h.pnl)}`}>{amt(h.pnl, true)}</span>
        <span className="mt-1 flex items-center justify-end gap-2">
          <span className="h-1 w-20 overflow-hidden rounded-sm bg-ink-soft">
            <i className={`block h-1 ${Number(h.pnl) < 0 ? "bg-ink-down" : "bg-ink-up"}`} style={{ width: `${Math.max(3, (Math.abs(Number(h.pnl_pct)) / maxPct) * 100)}%` }} />
          </span>
          <span className={`font-num text-xs ${tone(h.pnl)}`}>{pctText(h.pnl_pct)}</span>
        </span>
      </span>
      {sellAll.ask ? (
        <span className="flex items-center justify-end gap-1.5">
          <span className="whitespace-nowrap text-xs text-ink-dim">Sell all {h.qty}?</span>
          <button type="button" onClick={sellAll.sell} className={`${btnSell} min-h-8 whitespace-nowrap px-2.5 text-xs`}>
            Yes, sell
          </button>
          <button type="button" onClick={() => sellAll.setAsk(false)} className={`${btn} min-h-8 px-2.5 text-xs`}>
            No
          </button>
        </span>
      ) : (
      <span className="flex justify-end gap-1.5 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
        <button type="button" onClick={() => ticket.open({ symbol: h.symbol, side: "buy", product: "CNC", name: h.name })} className={`${btnSolid} min-h-8 px-2.5 text-xs`}>
          Buy
        </button>
        <button type="button" onClick={() => ticket.open({ symbol: h.symbol, side: "sell", product: "CNC", qty: h.qty, name: h.name })} className={`${btnDanger} min-h-8 px-2.5 text-xs`}>
          Sell
        </button>
        <button type="button" onClick={() => sellAll.setAsk(true)} className={`${btn} min-h-8 whitespace-nowrap px-2.5 text-xs`}>
          Sell at market
        </button>
      </span>
      )}
    </div>
  );
}

/* ---------- phone ---------- */

function PhoneHoldings({ rows, hidden, onHide }: Props) {
  const [sort, setSort] = useState<SortKey>("value");
  const [mode, setMode] = useState<ValueMode>("current");
  const [sortOpen, setSortOpen] = useState(false);
  const [openSym, setOpenSym] = useState<string | null>(null);
  const s = useMemo(() => summarize(rows), [rows]);
  const sorted = useMemo(() => sortHoldings(rows, sort), [rows, sort]);
  const amt = (v: string, signed = false) => (hidden ? MASK : rupees(v, signed));
  const up = rows.filter((h) => Number(h.pnl) >= 0).length;
  const sel = rows.find((h) => h.symbol === openSym) ?? null;

  return (
    <div className="space-y-3">
      <section aria-label="Holdings summary" className={`${card} p-4`}>
        <div className="flex items-center justify-between">
          <span className="text-[12.5px] text-ink-muted">Current value</span>
          <span className="flex items-center gap-1">
            <Link href="/paper/analysis" aria-label="Portfolio analysis" className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-ink-line px-2.5 text-xs text-ink-dim">
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
                <path d="M12 3v9h9M21 12a9 9 0 1 1-9-9" />
              </svg>
              Analysis
            </Link>
            <button type="button" onClick={onHide} aria-label={hidden ? "Show amounts" : "Hide amounts"} aria-pressed={hidden} className="inline-flex min-h-8 items-center gap-1.5 px-2 text-xs text-ink-muted">
              <EyeIcon off={hidden} small />
              {hidden ? "Show" : "Hide"}
            </button>
          </span>
        </div>
        <p aria-label="Holdings value" className="font-num text-[30px] font-semibold tabular-nums tracking-tight">
          {amt(s.value)}
        </p>
        <div className="my-3.5 h-px bg-ink-line" />
        <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-2.5 text-[13.5px]">
          <dt className="text-ink-muted">Invested</dt>
          <dd className="text-right font-num tabular-nums">{amt(s.invested)}</dd>
          <dt className="text-ink-muted">1D returns</dt>
          <dd className={`text-right font-num tabular-nums ${hidden ? "" : tone(s.day)}`}>
            {amt(s.day, true)} ({pctText(s.dayPct)})
          </dd>
          <dt className="text-ink-muted">Total returns</dt>
          <dd className={`text-right font-num tabular-nums ${hidden ? "" : tone(s.total)}`}>
            {amt(s.total, true)} ({pctText(s.totalPct)})
          </dd>
        </dl>
        <div className="mt-3.5 flex h-1.5 gap-0.5 overflow-hidden rounded-sm" aria-hidden>
          <i className="bg-ink-up" style={{ width: `${(up / rows.length) * 100}%` }} />
          <i className="bg-ink-down" style={{ width: `${((rows.length - up) / rows.length) * 100}%` }} />
        </div>
        <div className="mt-1.5 flex justify-between text-[11.5px] text-ink-muted">
          <span>{up} in profit</span>
          <span>{rows.length - up} in loss</span>
        </div>
      </section>

      <div className="flex items-center justify-between">
        <button type="button" onClick={() => setSortOpen(true)} className="flex min-h-10 items-center gap-2 text-[13px] text-ink-dim">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
            <path d="M4 7h16M7 12h10M10 17h4" />
          </svg>
          <span className="border-b border-dashed border-ink-bar">Sort: {SORTS.find((o) => o.id === sort)?.label}</span>
        </button>
        <button type="button" onClick={() => setMode(nextMode(mode))} aria-label={`Showing ${VALUE_MODES.find((m) => m.id === mode)?.label}; tap to switch`} className="flex min-h-10 items-center gap-1.5 text-[13px] text-ink-dim">
          <span className="font-num text-ink-muted">⇄</span>
          <span className="border-b border-dashed border-ink-bar">{VALUE_MODES.find((m) => m.id === mode)?.label}</span>
        </button>
      </div>

      <div className={`${card} overflow-hidden`}>
        {sorted.map((h) => (
          <PhoneRow key={h.symbol} h={h} mode={mode} hidden={hidden} onOpen={() => setOpenSym(h.symbol)} />
        ))}
      </div>

      <Sheet open={sortOpen} onClose={() => setSortOpen(false)} label="Sort holdings">
        <p className="mb-1.5 text-base font-bold">Sort by</p>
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
            className="flex min-h-[50px] w-full items-center justify-between border-b border-ink-soft text-left text-sm"
          >
            {o.label}
            <span className={`h-[18px] w-[18px] rounded-full ${sort === o.id ? "border-[6px] border-ink-text" : "border-2 border-ink-bar"}`} />
          </button>
        ))}
      </Sheet>

      <Sheet open={!!sel} onClose={() => setOpenSym(null)} label="Stock details">
        {sel && <StockSheet h={sel} hidden={hidden} total={s.value} />}
      </Sheet>
    </div>
  );
}

function PhoneRow({ h, mode, hidden, onOpen }: { h: Holding; mode: ValueMode; hidden: boolean; onOpen: () => void }) {
  const d = dayPct(h);
  const right =
    mode === "current"
      ? { top: hidden ? MASK : rupees(h.value ?? h.invested), cls: tone(h.pnl), sub: hidden ? "" : `(${rupees(h.invested)})` }
      : mode === "returns"
        ? { top: hidden ? MASK : rupees(h.pnl, true), cls: tone(h.pnl), sub: `(${pctText(h.pnl_pct)})` }
        : { top: hidden ? MASK : rupees(h.day_change, true), cls: tone(h.day_change), sub: `(${pctText(d)})` };
  return (
    <button type="button" onClick={onOpen} className="grid min-h-[72px] w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-ink-soft px-3.5 py-3 text-left last:border-b-0 active:bg-ink-raised">
      <span className="min-w-0">
        <span className="block truncate font-semibold">{h.name || h.symbol}</span>
        <span className="mt-0.5 block font-num text-xs text-ink-muted">
          {h.qty} share{h.qty === 1 ? "" : "s"} · avg {money(h.avg)}
        </span>
        <span className="mt-1 flex items-center gap-1.5 text-xs">
          <span className="text-ink-faint">LTP</span>
          <span className="font-num">{h.ltp ? money(h.ltp) : "—"}</span>
          <span className={`font-num ${tone(d)}`}>{pctText(d)}</span>
        </span>
      </span>
      <span className="text-right">
        <span className={`block font-num text-[15px] font-semibold tabular-nums ${hidden ? "" : right.cls}`}>{right.top}</span>
        <span className="mt-0.5 block font-num text-xs text-ink-muted">{right.sub}</span>
      </span>
    </button>
  );
}

const RANGES: { id: string; interval: Interval; range: Range }[] = [
  { id: "1D", interval: "15m", range: "1d" },
  { id: "1W", interval: "15m", range: "1w" },
  { id: "1M", interval: "1d", range: "1m" },
  { id: "1Y", interval: "1d", range: "1y" },
];

/** Price chart with 1D / 1W / 1M / 1Y and the user's average price as a dashed line, then a
 * link to the full chart. Used in the holding and MTF detail sheets. */
export function PriceChart({ symbol, avg, up }: { symbol: string; avg: string; up: boolean }) {
  const [range, setRange] = useState("1M");
  const r = RANGES.find((x) => x.id === range) ?? RANGES[2];
  const q = useQuery({ queryKey: ["candles", symbol, r.interval, r.range], queryFn: () => endpoints.candles(symbol, r.interval, r.range), staleTime: 5 * 60_000 });
  const closes = (q.data?.candles ?? []).map((c) => Number(c.c));
  const W = 320;
  const H = 110;
  const { points, baseY } = sparkPath(closes, Number(avg), W, H);
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="mt-3.5 mb-2 block h-[110px] w-full" role="img" aria-label={`${symbol} price, ${range}`}>
        {baseY !== null && <line x1="0" x2={W} y1={baseY} y2={baseY} stroke="var(--ink-faint)" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />}
        {points && <polyline points={points} fill="none" stroke={up ? "var(--ink-up)" : "var(--ink-down)"} strokeWidth="1.6" vectorEffect="non-scaling-stroke" />}
      </svg>
      <div className="flex items-center justify-between">
        <div role="group" aria-label="Chart range" className="flex gap-1">
          {RANGES.map((x) => (
            <button key={x.id} type="button" aria-pressed={range === x.id} onClick={() => setRange(x.id)} className={chip(range === x.id)}>
              {x.id}
            </button>
          ))}
        </div>
        <span className="text-[11px] text-ink-faint">- - your avg</span>
      </div>
    </div>
  );
}

function StockSheet({ h, hidden, total }: { h: Holding; hidden: boolean; total: string }) {
  const ticket = useTicket();
  const sellAll = useSellAll(h);
  const d = dayPct(h);
  const amt = (v: string) => (hidden ? MASK : money(v));
  return (
    <div>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-lg font-bold">{h.name || h.symbol}</p>
          <p className="text-xs text-ink-muted">NSE: {h.symbol}</p>
        </div>
        <div className="text-right">
          <p className="font-num text-lg font-semibold">{h.ltp ? rupees(h.ltp) : "—"}</p>
          <p className={`font-num text-xs ${tone(d)}`}>{pctText(d)} today</p>
        </div>
      </div>
      <PriceChart symbol={h.symbol} avg={h.avg} up={Number(h.pnl) >= 0} />
      <p className="mt-4 mb-2 text-xs text-ink-muted">Your investment</p>
      <dl className="grid grid-cols-3 gap-x-2.5 gap-y-3 rounded-lg border border-ink-line p-3">
        <Stat k="Shares" v={String(h.qty)} />
        <Stat k="Avg price" v={money(h.avg)} />
        <Stat k="Weight" v={`${share(h.value ?? h.invested, total)}%`} />
        <Stat k="Invested" v={amt(h.invested)} />
        <Stat k="Current" v={amt(h.value ?? h.invested)} />
        <Stat k="Returns" v={hidden ? MASK : rupees(h.pnl, true)} cls={tone(h.pnl)} />
      </dl>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button type="button" onClick={() => ticket.open({ symbol: h.symbol, side: "sell", product: "CNC", qty: h.qty, name: h.name })} className={`${btn} min-h-12 text-sm`}>
          Sell
        </button>
        <button type="button" onClick={() => ticket.open({ symbol: h.symbol, side: "buy", product: "CNC", name: h.name })} className={`${btnSolid} min-h-12 text-sm`}>
          Buy more
        </button>
      </div>
      {sellAll.ask ? (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button type="button" onClick={() => sellAll.setAsk(false)} className={`${btn} min-h-12 text-sm`}>
            No
          </button>
          <button type="button" onClick={sellAll.sell} className={`${btnSell} min-h-12 text-sm`}>
            Yes, sell all {h.qty}
          </button>
        </div>
      ) : (
        <button type="button" onClick={() => sellAll.setAsk(true)} className={`${btnDanger} mt-2 min-h-12 w-full text-sm`}>
          Sell all {h.qty} at market
        </button>
      )}
      <Link href={`/stock/${h.symbol}`} className="mt-3 block text-center text-[13px] text-ink-dim">
        Open full chart ›
      </Link>
    </div>
  );
}

function Stat({ k, v, cls = "" }: { k: string; v: string; cls?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] text-ink-faint">{k}</dt>
      <dd className={`truncate font-num text-[13.5px] ${cls}`}>{v}</dd>
    </div>
  );
}

/** Last session's 15-minute closes against the previous close (dashed). */
function Sparkline({ symbol }: { symbol: string }) {
  const q = useQuery({ queryKey: ["candles", symbol, "15m", "1w"], queryFn: () => endpoints.candles(symbol, "15m", "1w"), staleTime: 5 * 60_000 });
  const w = 120;
  const hgt = 32;
  const { closes, base } = lastSession(q.data?.candles ?? []);
  const { points, baseY } = sparkPath(closes, base, w, hgt);
  const up = closes.length > 1 && closes[closes.length - 1] >= (base ?? closes[0]);
  return (
    <svg viewBox={`0 0 ${w} ${hgt}`} preserveAspectRatio="none" className="h-8 w-[120px]" aria-hidden data-spark={points ? (up ? "up" : "down") : "none"}>
      {baseY !== null && <line x1="0" x2={w} y1={baseY} y2={baseY} stroke="var(--ink-bar)" strokeDasharray="2 3" strokeWidth="1" />}
      {points && <polyline points={points} fill="none" stroke={up ? "var(--ink-up)" : "var(--ink-down)"} strokeWidth="1.6" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
    </svg>
  );
}

export function EyeIcon({ off, small }: { off: boolean; small?: boolean }) {
  const s = small ? 17 : 20;
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
      {off && <path d="M3 3l18 18" strokeLinecap="round" />}
    </svg>
  );
}
