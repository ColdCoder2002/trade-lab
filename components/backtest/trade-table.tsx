"use client";

import { useState } from "react";

import { REASON_LABEL } from "@/lib/backtest/form";
import { CHARGE_INFO, CHARGE_KEYS, holdLabel } from "@/lib/backtest/report";
import { rupees, signed } from "@/lib/format";
import type { BacktestResult, BacktestTrade } from "@/lib/backtest/types";
import { istLabel } from "@/components/chart/chart-theme";

const pnlTone = (v: string) => (Number(v) >= 0 ? "text-emerald-400" : "text-red-400");

/** Why the trade happened, how long it lasted and what it cost. */
export function TradeDetails({ t, intraday, onChart, stacked = false }: { t: BacktestTrade; intraday: boolean; onChart?: () => void; stacked?: boolean }) {
  return (
    <div className={`grid grid-cols-1 gap-3 rounded-lg bg-zinc-900/60 p-3 text-xs leading-relaxed ${stacked ? "" : "sm:grid-cols-2"}`}>
      <div className="space-y-2">
        <div>
          <p className="font-semibold text-sky-300">
            {t.side === "short" ? "Why it shorted" : "Why it bought"} · {istLabel(t.entry_t, intraday)}
          </p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-zinc-300">
            {t.entry_reasons.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
        <div>
          <p className={`font-semibold ${pnlTone(t.net_pnl)}`}>
            {t.is_open ? "Still open" : `Why it ${t.side === "short" ? "covered" : "sold"}: ${REASON_LABEL[t.exit_reason]}`} ·{" "}
            {istLabel(t.exit_t, intraday)}
          </p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-zinc-300">
            {t.exit_reasons.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
        <p className="text-zinc-400">
          Held <span className="font-medium text-zinc-200">{holdLabel(t.days_held)}</span> ({t.bars_held} candle{t.bars_held === 1 ? "" : "s"}) ·{" "}
          {t.qty} shares · gross {rupees(t.gross_pnl, true)} − charges {rupees(t.charges)} ={" "}
          <span className={pnlTone(t.net_pnl)}>{rupees(t.net_pnl, true)}</span>
        </p>
        {onChart && (
          <button type="button" onClick={onChart} className="text-sky-400 hover:underline">
            Show this trade on the chart →
          </button>
        )}
      </div>
      <table className="h-fit w-full tabular-nums">
        <caption className="mb-1 text-left font-semibold text-zinc-300">Charges on this trade (buy + sell)</caption>
        <tbody>
          {CHARGE_KEYS.map((k) => (
            <tr key={k} className="border-b border-zinc-800/60">
              <td className="py-1 text-zinc-400">{CHARGE_INFO[k].label}</td>
              <td className="py-1 text-right">{rupees(t.charges_detail[k])}</td>
            </tr>
          ))}
          <tr>
            <td className="py-1 font-medium">Total</td>
            <td className="py-1 text-right font-medium">{rupees(t.charges_detail.total)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

export function TradeTable({ r, onChart }: { r: BacktestResult; onChart?: (i: number) => void }) {
  const [open, setOpen] = useState<number | null>(null);
  const intraday = r.product === "MIS";
  if (!r.trades.length) return <p className="py-6 text-center text-sm text-zinc-500">No trades in this period.</p>;
  const toggle = (i: number) => setOpen(open === i ? null : i);

  return (
    <div>
      <p className="mb-2 text-xs text-zinc-500">Tap a trade to see why it bought and sold, how long it was held and its charges.</p>
      {/* phones: cards */}
      <ul className="space-y-2 sm:hidden">
        {r.trades.map((t, i) => (
          <li key={`${t.entry_t}-${i}`} className="rounded-xl border border-zinc-800">
            <button type="button" onClick={() => toggle(i)} aria-expanded={open === i} className="w-full p-3 text-left">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium">
                  #{i + 1} · {REASON_LABEL[t.exit_reason]}
                  {t.side === "short" && <span className="ml-1 text-[10px] text-pink-400">SHORT</span>}
                </span>
                <span className={`text-sm font-semibold tabular-nums ${pnlTone(t.net_pnl)}`}>{rupees(t.net_pnl, true)}</span>
              </div>
              <div className="mt-1 flex justify-between text-[11px] text-zinc-500 tabular-nums">
                <span>
                  {istLabel(t.entry_t, intraday)} → {t.is_open ? "open" : istLabel(t.exit_t, intraday)}
                </span>
                <span>{holdLabel(t.days_held)}</span>
              </div>
              <div className="flex justify-between text-[11px] text-zinc-500 tabular-nums">
                <span>
                  {rupees(t.entry_price)} → {rupees(t.exit_price)}
                </span>
                <span className={pnlTone(t.pnl_pct)}>{signed(t.pnl_pct)}%</span>
              </div>
            </button>
            {open === i && (
              <div className="px-3 pb-3">
                <TradeDetails t={t} intraday={intraday} onChart={onChart && (() => onChart(i))} />
              </div>
            )}
          </li>
        ))}
      </ul>
      {/* larger screens: table */}
      <div className="hidden max-h-[32rem] overflow-auto rounded-xl border border-zinc-800 sm:block">
        <table className="w-full text-sm tabular-nums">
          <thead className="sticky top-0 z-10 bg-zinc-950 text-xs text-zinc-500">
            <tr>
              <th className="p-2 text-left">#</th>
              <th className="p-2 text-left">Buy</th>
              <th className="p-2 text-left">Sell</th>
              <th className="p-2 text-left">Held</th>
              <th className="p-2 text-right">Qty</th>
              <th className="p-2 text-left">Exit reason</th>
              <th className="p-2 text-right">Charges</th>
              <th className="p-2 text-right">Net P&amp;L</th>
            </tr>
          </thead>
          <tbody>
            {r.trades.map((t, i) => (
              <Row key={`${t.entry_t}-${i}`} t={t} i={i} open={open === i} intraday={intraday} onToggle={() => toggle(i)} onChart={onChart} />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Row({
  t,
  i,
  open,
  intraday,
  onToggle,
  onChart,
}: {
  t: BacktestTrade;
  i: number;
  open: boolean;
  intraday: boolean;
  onToggle: () => void;
  onChart?: (i: number) => void;
}) {
  return (
    <>
      <tr onClick={onToggle} aria-expanded={open} className={`cursor-pointer border-t border-zinc-800 hover:bg-zinc-900/60 ${open ? "bg-zinc-900/60" : ""}`}>
        <td className="p-2 text-zinc-500">
          <span className={`mr-1 inline-block transition-transform ${open ? "rotate-90" : ""}`}>›</span>
          {i + 1}
          {t.side === "short" && <span className="ml-1 text-[10px] text-pink-400">S</span>}
        </td>
        <td className="p-2">
          {istLabel(t.entry_t, intraday)}
          <div className="text-xs text-zinc-500">{rupees(t.entry_price)}</div>
        </td>
        <td className="p-2">
          {t.is_open ? "Open" : istLabel(t.exit_t, intraday)}
          <div className="text-xs text-zinc-500">
            {rupees(t.exit_price)}
            {t.is_open && " (last close)"}
          </div>
        </td>
        <td className="p-2 text-zinc-300">
          {holdLabel(t.days_held)}
          <div className="text-xs text-zinc-500">{t.bars_held} candles</div>
        </td>
        <td className="p-2 text-right">{t.qty}</td>
        <td className="p-2">
          {REASON_LABEL[t.exit_reason]}
          {t.ambiguous && (
            <span title="Stop and target in the same candle" className="ml-1 text-amber-400">
              ?
            </span>
          )}
        </td>
        <td className="p-2 text-right text-zinc-400">{rupees(t.charges)}</td>
        <td className={`p-2 text-right ${pnlTone(t.net_pnl)}`}>
          {rupees(t.net_pnl, true)}
          <div className="text-xs">{signed(t.pnl_pct)}%</div>
        </td>
      </tr>
      {open && (
        <tr className="border-t border-zinc-800/50">
          <td colSpan={8} className="p-2">
            <TradeDetails t={t} intraday={intraday} onChart={onChart && (() => onChart(i))} />
          </td>
        </tr>
      )}
    </>
  );
}
