"use client";

import { useState } from "react";

import type { MultiStock } from "@/lib/backtest/types";
import { money } from "@/lib/format";
import { pct, RankBadge, ReturnBar, Tag, tone } from "@/components/backtest/scan/ui";

type Key = "return" | "cagr" | "trades" | "win" | "dd" | "bh" | "test" | "symbol";
const COLS: { key: Key; label: string }[] = [
  { key: "return", label: "Return" },
  { key: "cagr", label: "CAGR" },
  { key: "win", label: "Win rate" },
  { key: "trades", label: "Trades" },
  { key: "dd", label: "Max DD" },
  { key: "bh", label: "Buy & hold" },
  { key: "test", label: "Test 30%" },
];

const val = (s: MultiStock, k: Key): number => {
  const r = s.row;
  switch (k) {
    case "return":
      return Number(r.return_pct);
    case "cagr":
      return Number(r.cagr_pct);
    case "trades":
      return r.trades;
    case "win":
      return Number(r.win_rate_pct);
    case "dd":
      return -Number(r.max_drawdown_pct);
    case "bh":
      return s.buy_hold_pct === null ? -Infinity : Number(s.buy_hold_pct);
    case "test":
      return r.test_return_pct === null ? -Infinity : Number(r.test_return_pct);
    case "symbol":
      return 0;
  }
};

/** Every stock's own result: table on wide screens, cards on phones. Each links to its full report. */
export function StockTable({ stocks, reportHref }: { stocks: MultiStock[]; reportHref: (s: MultiStock) => string }) {
  const [sort, setSort] = useState<Key>("return");
  const [desc, setDesc] = useState(true);
  const rows = [...stocks].sort((a, b) => {
    const cmp = sort === "symbol" ? a.symbol.localeCompare(b.symbol) : val(a, sort) - val(b, sort) || 0;
    return desc ? -cmp : cmp;
  });
  const scale = Math.max(1, ...stocks.map((s) => Math.abs(Number(s.row.return_pct))));
  const on = (k: Key) => (k === sort ? setDesc(!desc) : (setSort(k), setDesc(k !== "symbol")));
  const arrow = (k: Key) => (k === sort ? (desc ? " ↓" : " ↑") : "");
  return (
    <>
      <ul className="grid grid-cols-1 gap-2 md:grid-cols-2 lg:hidden" aria-label="Stocks">
        {rows.map((s, i) => (
          <li key={s.symbol} className="min-w-0 rounded-xl border border-zinc-800/80 bg-zinc-950/40">
            <a href={reportHref(s)} target="_blank" rel="noopener" className="block space-y-2.5 p-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 gap-2.5">
                  <RankBadge i={i} />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{s.symbol}</span>
                    {s.industry && <Tag>{s.industry}</Tag>}
                  </span>
                </div>
                <span className={`shrink-0 text-lg font-bold tabular-nums ${tone(s.row.return_pct)}`}>{pct(s.row.return_pct)}</span>
              </div>
              <ReturnBar value={Number(s.row.return_pct)} scale={scale} benchmark={s.buy_hold_pct === null ? null : Number(s.buy_hold_pct)} />
              <div className="grid grid-cols-3 gap-2 text-xs">
                {[
                  ["CAGR", pct(s.row.cagr_pct), tone(s.row.cagr_pct)],
                  ["Win rate", s.row.trades ? `${money(s.row.win_rate_pct)}%` : "—", ""],
                  ["Trades", String(s.row.trades), ""],
                  ["Max DD", `−${money(s.row.max_drawdown_pct)}%`, "text-red-400"],
                  ["Buy & hold", pct(s.buy_hold_pct), tone(s.buy_hold_pct)],
                  ["Test 30%", pct(s.row.test_return_pct), tone(s.row.test_return_pct)],
                ].map(([k, v, c]) => (
                  <div key={k} className="min-w-0">
                    <div className="text-[10px] uppercase tracking-wide text-zinc-500">{k}</div>
                    <div className={`truncate text-sm tabular-nums ${c}`}>{v}</div>
                  </div>
                ))}
              </div>
            </a>
          </li>
        ))}
      </ul>
      <div className="hidden overflow-hidden rounded-xl border border-zinc-800/70 lg:block">
        <table className="w-full text-sm" aria-label="Stocks">
          <thead className="bg-zinc-900/60 text-[11px] uppercase tracking-wide text-zinc-500">
            <tr>
              <th className="w-12 px-3 py-2.5 text-left font-medium">#</th>
              <th className="px-2 py-2.5 text-left font-medium">
                <button type="button" onClick={() => on("symbol")} className="uppercase hover:text-zinc-200">
                  Stock{arrow("symbol")}
                </button>
              </th>
              {COLS.map((c) => (
                <th key={c.key} className="px-2 py-2.5 text-right font-medium" aria-sort={sort === c.key ? (desc ? "descending" : "ascending") : "none"}>
                  <button type="button" onClick={() => on(c.key)} className={`uppercase hover:text-zinc-200 ${sort === c.key ? "text-zinc-200" : ""}`}>
                    {c.label}
                    {arrow(c.key)}
                  </button>
                </th>
              ))}
              <th className="px-3 py-2.5" />
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {rows.map((s, i) => (
              <tr key={s.symbol} className="border-t border-zinc-800/60 hover:bg-zinc-900/50">
                <td className="px-3 py-2.5 align-top">
                  <RankBadge i={i} />
                </td>
                <td className="px-2 py-2.5 align-top">
                  <div className="font-medium leading-5">{s.symbol}</div>
                  <div className="max-w-[220px] truncate text-[11px] text-zinc-500">{s.industry || s.name}</div>
                </td>
                <td className="w-36 px-2 py-2.5 text-right align-top">
                  <div className={`font-semibold leading-5 ${tone(s.row.return_pct)}`}>{pct(s.row.return_pct)}</div>
                  <div className="mt-2">
                    <ReturnBar value={Number(s.row.return_pct)} scale={scale} benchmark={s.buy_hold_pct === null ? null : Number(s.buy_hold_pct)} />
                  </div>
                </td>
                <td className={`px-2 py-2.5 text-right align-top leading-5 ${tone(s.row.cagr_pct)}`}>{pct(s.row.cagr_pct)}</td>
                <td className="px-2 py-2.5 text-right align-top leading-5">{s.row.trades ? `${money(s.row.win_rate_pct)}%` : "—"}</td>
                <td className="px-2 py-2.5 text-right align-top leading-5">{s.row.trades}</td>
                <td className="px-2 py-2.5 text-right align-top leading-5 text-red-400">−{money(s.row.max_drawdown_pct)}%</td>
                <td className={`px-2 py-2.5 text-right align-top leading-5 ${tone(s.buy_hold_pct)}`}>{pct(s.buy_hold_pct)}</td>
                <td className={`px-2 py-2.5 text-right align-top leading-5 ${tone(s.row.test_return_pct)}`}>{pct(s.row.test_return_pct)}</td>
                <td className="px-3 py-2.5 text-right align-top">
                  <a href={reportHref(s)} target="_blank" rel="noopener" className="text-xs text-sky-400 hover:underline">
                    Report ↗
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
