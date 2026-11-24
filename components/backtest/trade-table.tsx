"use client";

import { REASON_LABEL } from "@/lib/backtest/form";
import { rupees, signed } from "@/lib/format";
import type { BacktestResult } from "@/lib/backtest/types";
import { istLabel } from "@/components/chart/chart-theme";

export function TradeTable({ r }: { r: BacktestResult }) {
  const intraday = r.product === "MIS";
  if (!r.trades.length) return <p className="py-6 text-center text-sm text-zinc-500">No trades in this period.</p>;
  return (
    <div className="max-h-96 overflow-auto rounded-xl border border-zinc-800">
      <table className="w-full min-w-[640px] text-sm tabular-nums">
        <thead className="sticky top-0 bg-zinc-950 text-xs text-zinc-500">
          <tr>
            <th className="p-2 text-left">#</th>
            <th className="p-2 text-left">Entry</th>
            <th className="p-2 text-left">Exit</th>
            <th className="p-2 text-right">Qty</th>
            <th className="p-2 text-left">Reason</th>
            <th className="p-2 text-right">Charges</th>
            <th className="p-2 text-right">Net P&amp;L</th>
          </tr>
        </thead>
        <tbody>
          {r.trades.map((t, i) => (
            <tr key={`${t.entry_t}-${i}`} className="border-t border-zinc-800">
              <td className="p-2 text-zinc-500">
                {i + 1}
                {t.side === "short" && <span className="ml-1 text-[10px] text-red-400">S</span>}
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
              <td className="p-2 text-right">{t.qty}</td>
              <td className="p-2">
                {REASON_LABEL[t.exit_reason]}
                {t.ambiguous && <span title="Stop and target in the same candle" className="ml-1 text-amber-400">?</span>}
              </td>
              <td className="p-2 text-right text-zinc-400">{rupees(t.charges)}</td>
              <td className={`p-2 text-right ${Number(t.net_pnl) >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                {rupees(t.net_pnl, true)}
                <div className="text-xs">{signed(t.pnl_pct)}%</div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
