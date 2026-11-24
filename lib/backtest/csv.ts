/** Trade list of a backtest as CSV (opens in Excel / Google Sheets). */

import type { BacktestResult } from "@/lib/backtest/types";

const IST_MS = 5.5 * 3600 * 1000;

/** "2026-01-31 09:15" in IST. */
export function istStamp(t: number): string {
  return new Date(t * 1000 + IST_MS).toISOString().slice(0, 16).replace("T", " ");
}

function cell(v: string | number): string {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function tradesCsv(r: BacktestResult): string {
  const head = ["#", "Side", "Entry (IST)", "Entry price", "Exit (IST)", "Exit price", "Qty", "Exit reason", "Days held", "Gross P&L", "Charges", "Net P&L", "P&L %", "Open"];
  const rows = r.trades.map((t, i) => [
    i + 1,
    t.side,
    istStamp(t.entry_t),
    t.entry_price,
    istStamp(t.exit_t),
    t.exit_price,
    t.qty,
    t.exit_reason,
    t.days_held,
    t.gross_pnl,
    t.charges,
    t.net_pnl,
    t.pnl_pct,
    t.is_open ? "yes" : "no",
  ]);
  return [head, ...rows].map((row) => row.map(cell).join(",")).join("\n") + "\n";
}

export function csvFileName(r: BacktestResult): string {
  return `${r.symbol}-${r.strategy.id}-${r.timeframe}-trades.csv`.replace(/[^A-Za-z0-9._-]/g, "_");
}

/** Starts a download of the CSV in the browser. */
export function downloadCsv(r: BacktestResult): void {
  const url = URL.createObjectURL(new Blob([tradesCsv(r)], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = csvFileName(r);
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
