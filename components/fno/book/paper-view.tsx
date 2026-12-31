"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "motion/react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { CountUp } from "@/components/common/count-up";
import { OpenNow } from "@/components/fno/book/open-now";
import { BookShell, Loading, money, Panel, PaperTabs, tone } from "@/components/fno/book/shell";
import { Track } from "@/components/fno/switch-track";
import { endpoints } from "@/lib/api";
import { capitalPct, HEAT_RANGES, heatmap, inRange, limitUsed, monthLabels, rangeStart, type Cell, type FnoSummary, type HeatRange } from "@/lib/fno/book";
import { dayLabel } from "@/lib/fno/sim";

export function FnoPaperView() {
  return <BookShell tab="Paper">{(desktop) => <Paper desktop={desktop} />}</BookShell>;
}

function Paper({ desktop }: { desktop: boolean }) {
  const q = useQuery({ queryKey: ["fno-paper-summary"], queryFn: endpoints.fnoPaperSummary, refetchInterval: 60_000 });
  if (!q.data) return <Loading error={q.error} />;
  const s = q.data;
  if (!desktop)
    return (
      <div className="flex flex-col gap-3 pt-1">
        <PaperTabs on="Paper" />
        <Funds s={s} desktop={false} />
        {s.rules.blocked && <Rules s={s} />}
        <OpenNow capital={s.funds.capital} desktop={false} />
        <Heat s={s} desktop={false} />
        {!s.rules.blocked && <Rules s={s} />}
        <Totals s={s} desktop={false} />
      </div>
    );
  return (
    <>
      <PaperTabs on="Paper" />
      <Funds s={s} desktop />
      <div className="mt-4 grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(300px,360px)] grid-rows-1 gap-4">
        <div className="flex min-h-0 min-w-0 flex-col gap-4 overflow-y-auto overscroll-contain">
          <OpenNow capital={s.funds.capital} desktop />
          <Heat s={s} desktop />
          <Totals s={s} desktop />
        </div>
        <div className="min-h-0 overflow-y-auto overscroll-contain">
          <Rules s={s} />
        </div>
      </div>
    </>
  );
}

/** ₹10 lakh wallet, all of it trades. The total shows only here. */
function Funds({ s, desktop }: { s: FnoSummary; desktop: boolean }) {
  const f = s.funds;
  const net = Number(s.totals.net);
  const items: [string, string, string?][] = [
    ["Wallet", money(f.total)],
    ["Now", money(f.equity), tone(net)],
    ["Available", money(f.available)],
    ["In trades", money(f.in_use)],
  ];
  return (
    <div
      className={`mt-3 overflow-hidden rounded-xl border border-f-ln bg-f-pn ${desktop ? "grid grid-cols-4 divide-x divide-f-ln" : "grid grid-cols-2 divide-f-ln [&>*]:border-f-ln [&>*:nth-child(odd)]:border-r [&>*:nth-child(-n+2)]:border-b"}`}
      data-testid="fno-funds"
    >
      {items.map(([k, v, c], i) => (
        <motion.div
          key={k}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.04 * i }}
          className={desktop ? "px-4 py-3" : "px-3 py-2.5"}
        >
          <p className="text-[10px] uppercase tracking-wide text-f-z">
            {k}
            {k === "In trades" && <span className="ml-1 normal-case text-f-z">· {capitalPct(Number(f.in_use), f.capital)}% of capital</span>}
          </p>
          <p className={`font-fmono font-bold tabular-nums ${desktop ? "text-lg" : "text-base"} ${c ?? "text-f-tx"}`}>{v}</p>
        </motion.div>
      ))}
    </div>
  );
}

const CELL: Record<number, string> = {
  0: "bg-f-pn2",
  1: "bg-f-up/25",
  2: "bg-f-up/45",
  3: "bg-f-up/70",
  4: "bg-f-up",
  [-1]: "bg-f-dn/25",
  [-2]: "bg-f-dn/45",
  [-3]: "bg-f-dn/70",
  [-4]: "bg-f-dn",
};
const ROWS = ["Mon", "Tue", "Wed", "Thu", "Fri"];

/** GitHub-style: one square per trading day; greener = bigger profit, redder = bigger loss. */
function Heat({ s, desktop }: { s: FnoSummary; desktop: boolean }) {
  const [range, setRange] = useState<HeatRange>("6m");
  const [from, setFrom] = useState(() => s.totals.first_day ?? rangeStart("1m", s.today));
  const [to, setTo] = useState(s.today);
  const start = range === "custom" ? from : rangeStart(range, s.today);
  const end = range === "custom" ? (to < start ? start : to) : s.today;
  const r = inRange(s.days, start, end);
  const weeks = heatmap(r.days, start, end);
  const labels = monthLabels(weeks);
  const [hover, setHover] = useState<Cell | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // phone: the newest days are on the right, so open scrolled to the end
    if (box.current) box.current.scrollLeft = box.current.scrollWidth;
  }, [start, end]);
  const pick = "rounded-md border border-f-ln bg-f-pn2 px-2 py-1 text-[11px] text-f-tx";
  return (
    <Panel
      title="Daily P&L"
      right={
        <span className="flex flex-wrap items-center justify-end gap-2 text-[11px] text-f-z">
          <span>
            <span className="text-f-up">{r.green} green</span> · <span className="text-f-dn">{r.red} red</span>
          </span>
          <select aria-label="Heatmap range" value={range} onChange={(e) => setRange(e.target.value as HeatRange)} className={pick}>
            {HEAT_RANGES.map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </span>
      }
    >
      {range === "custom" && (
        <div className="mb-3 flex flex-wrap items-center gap-2 text-[11px] text-f-z">
          From
          <input type="date" aria-label="From date" value={from} max={s.today} onChange={(e) => e.target.value && setFrom(e.target.value)} className={pick} />
          to
          <input type="date" aria-label="To date" value={to} max={s.today} onChange={(e) => e.target.value && setTo(e.target.value)} className={pick} />
        </div>
      )}
      <div ref={box} className={desktop ? "" : "overflow-x-auto pb-1"} data-testid="fno-heatmap">
        <div
          className={desktop ? "grid gap-[4px]" : "grid w-max gap-[3px]"}
          style={{
            gridTemplateColumns: desktop ? `28px repeat(${weeks.length}, minmax(0, 56px))` : `28px repeat(${weeks.length}, 14px)`,
            gridTemplateRows: desktop ? "14px repeat(5, auto)" : "13px repeat(5, 14px)",
            gridAutoFlow: "column",
          }}
        >
          <span />
          {ROWS.map((d) => (
            <span key={d} className="self-center text-[9px] text-f-z">
              {d}
            </span>
          ))}
          {weeks.map((col, i) => [
            <span key={`m${col[0].day}`} className="whitespace-nowrap text-[9px] text-f-z">
              {labels[i] ?? ""}
            </span>,
            ...col.map((c) =>
              c.future || c.day < start ? (
                <span key={c.day} className={desktop ? "aspect-square" : ""} />
              ) : (
                <Link
                  key={c.day}
                  href={c.trades || c.net ? `/fno/journal?day=${c.day}` : "#"}
                  onMouseEnter={() => setHover(c)}
                  onFocus={() => setHover(c)}
                  onMouseLeave={() => setHover(null)}
                  aria-label={`${c.day}: ${c.net === null ? "no trades" : money(c.net, true)}`}
                  className={`block ${desktop ? "aspect-square w-full rounded-[4px]" : "h-[14px] w-[14px] rounded-[3px]"} ${CELL[c.level]} ${c.day === s.today ? "ring-1 ring-f-tx/60" : ""}`}
                />
              ),
            ),
          ])}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-f-mu">
        <span className="min-h-[16px]">
          {hover ? (
            <>
              {dayLabel(hover.day)} ·{" "}
              {hover.net === null ? (
                "no trades"
              ) : (
                <>
                  <b className={tone(hover.net)}>{money(hover.net, true)}</b> · {hover.trades} trade{hover.trades === 1 ? "" : "s"}, {hover.wins} won
                </>
              )}
            </>
          ) : (
            "Tap a day to open its trades"
          )}
        </span>
        <span className="flex items-center gap-1">
          Loss
          {[-4, -3, -2, -1, 0, 1, 2, 3, 4].map((l) => (
            <span key={l} className={`h-[10px] w-[10px] rounded-[2px] ${CELL[l]}`} />
          ))}
          Profit
        </span>
      </div>
    </Panel>
  );
}

function Totals({ s, desktop }: { s: FnoSummary; desktop: boolean }) {
  const t = s.totals;
  const tiles: [string, number | null, (n: number) => string, string?][] = [
    ["Net P&L", Number(t.net), (n) => money(Math.round(n), true), tone(t.net)],
    ["Trades", t.trades, (n) => String(Math.round(n))],
    ["Win rate", t.win_rate === null ? null : Number(t.win_rate), (n) => `${n.toFixed(1)}%`],
    ["Charges", Number(t.charges), (n) => money(Math.round(n))],
    ["Avg win", t.avg_win === null ? null : Number(t.avg_win), (n) => money(Math.round(n), true), "text-f-up"],
    ["Avg loss", t.avg_loss === null ? null : Number(t.avg_loss), (n) => money(Math.round(n), true), "text-f-dn"],
    ["Best day", t.best_day === null ? null : Number(t.best_day), (n) => money(Math.round(n), true), tone(t.best_day)],
    ["Worst day", t.worst_day === null ? null : Number(t.worst_day), (n) => money(Math.round(n), true), tone(t.worst_day)],
  ];
  return (
    <div className={`grid gap-2 ${desktop ? "grid-cols-4" : "grid-cols-2"}`} data-testid="fno-totals">
      {tiles.map(([k, v, f, c]) => (
        <div key={k} className="rounded-xl border border-f-ln bg-f-pn px-3 py-2.5">
          <p className="text-[10px] uppercase tracking-wide text-f-z">{k}</p>
          <p className={`font-fmono text-lg font-bold tabular-nums ${c ?? "text-f-tx"}`}>{v === null ? "—" : <CountUp value={v} format={f} />}</p>
        </div>
      ))}
    </div>
  );
}

function Bar({ label, pnl, limit }: { label: string; pnl: string; limit: string }) {
  const used = limitUsed(pnl, limit);
  const color = used >= 100 ? "bg-f-dn" : used >= 70 ? "bg-f-am" : "bg-f-mu";
  return (
    <div>
      <div className="flex justify-between text-xs">
        <span className="text-f-mu">{label}</span>
        <span className="font-fmono tabular-nums">
          <span className={tone(pnl)}>{money(pnl, true)}</span>
          <span className="text-f-z"> / -{money(limit)}</span>
        </span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-f-pn2">
        <motion.div className={`h-full ${color}`} initial={{ width: 0 }} animate={{ width: `${used}%` }} transition={{ duration: 0.6 }} />
      </div>
    </div>
  );
}

/** 1% risk per trade, loss limits, stop-loss streak; why new trades are stopped. */
function Rules({ s }: { s: FnoSummary }) {
  const r = s.rules;
  const qc = useQueryClient();
  const keep = useMutation({
    mutationFn: endpoints.fnoKeepTrading,
    onSuccess: (rules) => qc.setQueryData<FnoSummary>(["fno-paper-summary"], (old) => old && { ...old, rules }),
  });
  const on = keep.isPending ? keep.variables : r.keep_trading;
  return (
    <Panel title="Capital rules">
      {r.blocked && (
        <p className="mb-3 rounded-lg border border-f-dn/40 bg-f-dn/10 px-3 py-2 text-xs font-semibold text-f-dn" data-testid="fno-blocked">
          {r.blocked}
        </p>
      )}
      {r.stops_block && (
        <button type="button" disabled={keep.isPending} onClick={() => keep.mutate(true)} className="-mt-1 mb-4 w-full rounded-lg bg-f-tx py-2.5 text-[13px] font-bold text-f-bg disabled:opacity-60">
          Keep trading
        </button>
      )}
      <div className="mb-3 flex items-baseline justify-between">
        <span className="text-xs text-f-mu">Risk per trade</span>
        <span className="font-fmono text-base font-bold tabular-nums">
          {money(r.risk_rs)} <span className="text-xs font-normal text-f-z">({Number(r.risk_pct)}%)</span>
        </span>
      </div>
      <div className="flex flex-col gap-3">
        <Bar label="Today (2%)" pnl={r.day_pnl} limit={r.day_limit} />
        <Bar label="This week (4%)" pnl={r.week_pnl} limit={r.week_limit} />
        <Bar label="This month (8%)" pnl={r.month_pnl} limit={r.month_limit} />
      </div>
      <div className="mt-3 flex items-center justify-between text-xs">
        <span className="text-f-mu">Stop-losses in a row today</span>
        <span className="flex gap-1">
          {[0, 1, 2].map((i) => (
            <span key={i} className={`h-2.5 w-6 rounded-full ${i < r.stops_in_a_row ? "bg-f-dn" : "bg-f-pn2"}`} />
          ))}
        </span>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label="Keep trading after 3 stop-losses"
        disabled={keep.isPending}
        onClick={() => keep.mutate(!on)}
        className="mt-3 flex w-full items-center gap-3 border-t border-f-ln pt-3 text-left"
      >
        <span className="min-w-0 flex-1">
          <b className="block text-[13px] font-semibold">Keep trading after 3 stop-losses</b>
          <span className="block text-xs text-f-mu">{on ? "New trades and auto buy go on" : "New trades and auto buy stop for the day"}</span>
        </span>
        <Track on={on} />
      </button>
      {keep.error && (
        <p className="mt-2 text-xs text-f-dn" role="alert">
          {keep.error.message}
        </p>
      )}
      <p className="mt-3 text-[11px] leading-relaxed text-f-z">Risk halves to 0.5% when 5% below the peak ({money(r.peak)})</p>
    </Panel>
  );
}
