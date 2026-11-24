"use client";

import { monthlyReturns } from "@/lib/backtest/monthly";
import type { BacktestResult } from "@/lib/backtest/types";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Green for a rising month, red for a falling one; stronger colour for bigger moves (10% = full). */
function shade(v: number | null): React.CSSProperties {
  if (v === null || Math.abs(v) < 0.005) return {};
  const a = Math.min(1, Math.abs(v) / 10) * 0.55 + 0.08;
  return { backgroundColor: v > 0 ? `rgba(16,185,129,${a})` : `rgba(239,68,68,${a})` };
}

const fmt = (v: number | null) => (v === null ? "" : `${v > 0 ? "+" : ""}${v.toFixed(1)}`);

/** Calendar of month-by-month returns (%), newest year first, with each year's total. */
export function MonthlyHeatmap({ r }: { r: BacktestResult }) {
  const rows = monthlyReturns(r.equity, Number(r.summary.capital));
  if (!rows.length) return <p className="py-6 text-center text-sm text-zinc-500">No equity data.</p>;
  return (
    <div>
      <p className="mb-2 text-[11px] text-zinc-500">Change of the account value in each calendar month, in %. Empty = outside the test period.</p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] border-separate border-spacing-0.5 text-center text-[11px] tabular-nums" aria-label="Monthly returns">
          <thead className="text-zinc-500">
            <tr>
              <th className="px-1 py-1 text-left font-medium">Year</th>
              {MONTHS.map((m) => (
                <th key={m} className="px-1 py-1 font-medium">
                  {m}
                </th>
              ))}
              <th className="px-1 py-1 font-semibold text-zinc-300">Year</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.year}>
                <td className="px-1 py-1.5 text-left font-medium text-zinc-300">{row.year}</td>
                {row.months.map((v, i) => (
                  <td key={i} style={shade(v)} className="rounded px-1 py-1.5 text-zinc-100" title={v === null ? undefined : `${MONTHS[i]} ${row.year}: ${fmt(v)}%`}>
                    {fmt(v)}
                  </td>
                ))}
                <td style={shade(row.total)} className="rounded px-1 py-1.5 font-semibold text-zinc-100">
                  {fmt(row.total)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
