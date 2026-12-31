"use client";

import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";

import { hm, Pnl, rupees, SideIcon } from "@/components/fno/calls/bits";
import { WinBar } from "@/components/fno/calls/summary";
import { endpoints } from "@/lib/api";
import { type BtTrade, type Period, periods, shortMoney, strikeOf, yearSize } from "@/lib/fno/strategies";

const utc = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", ...o });
const dayMonth = (iso: string) => utc(iso, { day: "2-digit", month: "short" });
export const fullDay = (iso: string) => utc(iso, { day: "2-digit", month: "short", year: "numeric" });

/** Every trade since 2021: pick a year, then open a month. */
export function Trades({ k, lastDay, desktop, pair = false }: { k: string; lastDay: string | null; desktop: boolean; pair?: boolean }) {
  const q = useQuery({ queryKey: ["fno-strategy-trades", k], queryFn: () => endpoints.fnoStrategyTrades(k), staleTime: 10 * 60_000 });
  const years = useMemo(() => periods(q.data?.trades ?? [], 4), [q.data]);
  const [picked, setPicked] = useState<string | null>(null);
  const [open, setOpen] = useState<ReadonlySet<string> | null>(null); // null: the newest month
  const toNewest = useCallback((el: HTMLElement | null) => {
    if (el) el.scrollLeft = el.scrollWidth;
  }, []);
  const y = years.find((x) => x.key === picked) ?? years[years.length - 1];
  const months = useMemo(() => (y ? periods(y.trades, 7).reverse() : []), [y]);
  const head = (
    <div className="mb-2.5 flex items-baseline justify-between gap-3">
      <h2 className="text-sm font-semibold">Year by year</h2>
      {lastDay && <span className="text-xs text-f-z">Data up to {fullDay(lastDay)}</span>}
    </div>
  );
  if (!y)
    return (
      <>
        {head}
        <p className={`text-sm ${q.error ? "text-f-dn" : "text-f-mu"}`}>{q.error ? q.error.message : q.data ? "No trades." : "Loading…"}</p>
      </>
    );
  const shown = open ?? new Set(months.slice(0, 1).map((m) => m.key));
  const toggle = (m: string) => {
    const next = new Set(shown);
    if (!next.delete(m)) next.add(m);
    setOpen(next);
  };
  const top = Math.max(1, ...years.map((x) => Math.abs(x.pnl)));
  return (
    <>
      {head}
      {/* phones: the row scrolls and starts at the newest year */}
      <div
        ref={toNewest}
        className="grid gap-1.5 overflow-x-auto overscroll-x-contain [scrollbar-width:none]"
        style={{ gridTemplateColumns: `repeat(${years.length}, minmax(56px, 1fr))` }}
        role="group"
        aria-label="Year"
      >
        {years.map((x) => (
          <button
            key={x.key}
            type="button"
            aria-pressed={x === y}
            onClick={() => {
              setPicked(x.key);
              setOpen(null);
            }}
            data-testid={`year-${x.key}`}
            className={`flex flex-col items-center rounded-[10px] border py-2 text-xs tabular-nums ${x === y ? "border-f-ln2 bg-f-pn2" : "border-transparent hover:bg-f-pn2"}`}
          >
            <span className="mb-1.5 flex h-12 items-end" aria-hidden>
              <i className={`block w-[22px] rounded-t ${x.pnl >= 0 ? "bg-f-up" : "bg-f-dn"}`} style={{ height: Math.max(3, (Math.abs(x.pnl) / top) * 46) }} />
            </span>
            <b className="font-semibold">{x.key}</b>
            <span className={`whitespace-nowrap ${desktop ? "" : "text-[11px]"} ${x.pnl >= 0 ? "text-f-up" : "text-f-dn"}`}>{shortMoney(x.pnl)}</span>
          </button>
        ))}
      </div>
      <p className="py-3 text-[13px] text-f-mu tabular-nums" data-testid="year-sum">
        <b className="font-semibold text-f-tx">{y.key}</b> · {y.trades.length} trade{y.trades.length === 1 ? "" : "s"} · {Math.round((y.won * 100) / y.trades.length)}% won ·{" "}
        <b className="font-semibold">
          <Pnl v={y.pnl} />
        </b>
        <span className="block text-xs text-f-z" data-testid="year-size">
          {pair ? "2 lots per trade" : yearSize(y.key)}
        </span>
      </p>
      {months.map((m) => (
        <Month key={m.key} m={m} open={shown.has(m.key)} onToggle={() => toggle(m.key)} desktop={desktop} />
      ))}
    </>
  );
}

function Month({ m, open, onToggle, desktop }: { m: Period; open: boolean; onToggle: () => void; desktop: boolean }) {
  const lost = m.trades.length - m.won;
  return (
    <div className="border-t border-f-ln" data-testid={`month-${m.key}`}>
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex w-full items-center gap-3 py-2.5 text-left">
        <span className="w-24 flex-none">
          <b className="block text-sm font-semibold">{utc(`${m.key}-01`, { month: "long" })}</b>
          <span className="block text-xs text-f-mu">
            {m.won} won, {lost} lost
          </span>
        </span>
        <WinBar won={m.won} lost={lost} className="h-[5px] w-11" />
        <b className="ml-auto text-[15px] font-semibold tabular-nums">
          <Pnl v={m.pnl} />
        </b>
        <span className={`text-[10px] text-f-z transition-transform ${open ? "rotate-180" : ""}`} aria-hidden>
          ▼
        </span>
      </button>
      {open && (
        <div className="@container pb-2">
          {desktop && (
            <div className={`${WIDE} ${COLS} pb-1.5 text-xs text-f-z`} aria-hidden>
              <span>Day</span>
              <span>Time</span>
              <span>Option</span>
              <span>Money used</span>
              <span>Entry → exit</span>
              <span>P&amp;L</span>
            </div>
          )}
          {[...m.trades].reverse().map((t) => (
            <TradeRow key={t.entry_ts} t={t} desktop={desktop} />
          ))}
        </div>
      )}
    </div>
  );
}

const COLS = "grid-cols-[48px_40px_minmax(84px,1fr)_78px_134px_104px] gap-2.5 px-1.5 [&>:nth-child(n+4)]:text-right";
const WIDE = "hidden @min-[560px]:grid";
const EXIT = { TARGET: "Target hit", STOP: "SL hit", CLOSE: "Closed" } as const;
const EXIT_TONE = { TARGET: "text-f-up", STOP: "text-f-dn", CLOSE: "text-f-mu" } as const;

function TradeRow({ t, desktop }: { t: BtTrade; desktop: boolean }) {
  const both = !!t.strike2;
  const side = both ? "CE + PE" : t.side;
  const used = rupees(Number(t.entry) * t.qty);
  const pnl = (
    <span className="block whitespace-nowrap">
      <b className="block text-sm font-semibold">
        <Pnl v={Number(t.pnl)} />
      </b>
      <span className={`block text-xs ${EXIT_TONE[t.exit_kind]}`}>
        {both && t.exit_kind === "TARGET" ? "Profit" : EXIT[t.exit_kind]} {hm(t.exit_ts)}
      </span>
    </span>
  );
  return (
    <div className="border-t border-f-ln py-2 text-[13px] tabular-nums" title={t.reason || undefined}>
      {desktop && (
        <div className={`${WIDE} ${COLS} items-center`}>
          <span className="whitespace-nowrap text-f-mu">{dayMonth(t.day)}</span>
          <span className="text-f-z">{hm(t.entry_ts)}</span>
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <b className="font-semibold">{strikeOf(t)}</b>
            <span className="whitespace-nowrap rounded border border-f-ln2 px-1 text-[11px] font-semibold text-f-mu">{side}</span>
          </span>
          <span>
            {used}
            <span className="block text-xs text-f-z">
              {t.lots} lot{t.lots === 1 ? "" : "s"}
            </span>
          </span>
          <span className="whitespace-nowrap text-f-mu">
            ₹{Number(t.entry).toFixed(2)} → ₹{Number(t.exit).toFixed(2)}
          </span>
          {pnl}
        </div>
      )}
      <div className={`${desktop ? "flex @min-[560px]:hidden" : "flex"} items-center gap-3`}>
        <SideIcon side={side} />
        <span className="min-w-0 flex-1">
          <b className="block text-sm font-semibold">{strikeOf(t)}</b>
          <span className="block text-xs text-f-mu">
            {dayMonth(t.day)}, {hm(t.entry_ts)} · {used} used
          </span>
        </span>
        <span className="flex-none text-right">{pnl}</span>
      </div>
    </div>
  );
}
