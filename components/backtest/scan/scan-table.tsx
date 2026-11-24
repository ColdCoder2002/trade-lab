"use client";

import { Fragment, useState } from "react";

import { REASON_LABEL, stopText, trailText } from "@/lib/backtest/form";
import { holdLabel } from "@/lib/backtest/report";
import { isHeldUp, reportHref, type Bench, type ScanResult, type ScanSettings, type SortKey } from "@/lib/backtest/scan";
import type { ExitReason } from "@/lib/backtest/types";
import { money, rupees } from "@/lib/format";
import { Meter, pct, RankBadge, ReturnBar, StrategyTags, Tag, tone } from "@/components/backtest/scan/ui";

type Col = { key: SortKey; label: string; hint: string };
const COLS: Col[] = [
  { key: "return", label: "Return", hint: "Net return after charges over the whole period" },
  { key: "cagr", label: "CAGR", hint: "Yearly growth rate" },
  { key: "win_rate", label: "Win rate", hint: "Share of trades that made money" },
  { key: "trades", label: "Trades", hint: "Number of trades" },
  { key: "max_dd", label: "Max DD", hint: "Biggest fall from a peak in equity" },
  { key: "profit_factor", label: "PF", hint: "Profit factor: gross profit / gross loss (above 1 = profitable)" },
  { key: "after_tax", label: "After tax", hint: "Return after estimated income tax" },
  { key: "train", label: "Train 70%", hint: "Return in the first 70% of the period" },
  { key: "test", label: "Test 30%", hint: "Return in the last 30% of the period; ✓ = made money in both parts" },
];

const TD = "px-2 py-3 text-right align-top";
const pf = (r: ScanResult) => (r.profit_factor === null ? (r.wins ? "∞" : "—") : money(r.profit_factor));

/** Test return with a fixed-width ✓ slot, so the numbers stay right-aligned. */
function TestValue({ r }: { r: ScanResult }) {
  return (
    <span className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap tabular-nums">
      <span className={tone(r.test_return_pct)}>{pct(r.test_return_pct)}</span>
      <span
        title={isHeldUp(r) ? "Made money in both train and test" : undefined}
        className={`inline-grid h-4 w-4 place-items-center rounded text-[10px] font-bold ${isHeldUp(r) ? "bg-violet-500/20 text-violet-400" : "invisible"}`}
      >
        ✓
      </span>
    </span>
  );
}

function Mini({ label, value, className = "" }: { label: string; value: React.ReactNode; className?: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-zinc-800/70 bg-zinc-950/50 px-2.5 py-2">
      <div className="text-[10px] uppercase tracking-wide text-zinc-500">{label}</div>
      <div className={`mt-0.5 break-words text-xs font-medium tabular-nums sm:text-sm ${className}`}>{value}</div>
    </div>
  );
}

function Detail({ r, settings }: { r: ScanResult; settings: ScanSettings }) {
  const intraday = r.timeframe === "1h" || r.timeframe === "15m";
  const h = r.hold;
  const reasons = (Object.entries(r.exit_reasons) as [ExitReason, number][]).sort((a, b) => b[1] - a[1]);
  const usedRisk = r.stop_loss || r.target || r.trailing;
  const avgHold = intraday ? `${money(h.avg_bars)} candles` : holdLabel(Math.round(Number(h.avg_days)));
  const range = intraday ? `${h.min_bars} – ${h.max_bars} candles` : `${holdLabel(h.min_days)} – ${holdLabel(h.max_days)}`;
  return (
    <div className="space-y-3 rounded-xl border border-zinc-800/60 bg-zinc-900/40 p-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Mini label="Net P&L" value={rupees(r.net_pnl, true)} className={tone(r.net_pnl)} />
        <Mini label="Wins / losses" value={`${r.wins} / ${r.losses}${r.open_trades ? ` (+${r.open_trades} open)` : ""}`} />
        <Mini label="Best trade" value={`${pct(r.best_pct)} · ${rupees(r.best, true)}`} className={tone(r.best)} />
        <Mini label="Worst trade" value={`${pct(r.worst_pct)} · ${rupees(r.worst, true)}`} className={tone(r.worst)} />
        <Mini label="Avg hold" value={r.trades ? avgHold : "—"} />
        <Mini label="Shortest – longest" value={r.trades ? range : "—"} />
        <Mini label="Charges · tax (est.)" value={`${rupees(r.charges)} · ${rupees(r.tax)}`} />
        <Mini label="Sharpe · in market" value={`${r.sharpe.toFixed(2)} · ${money(r.exposure_pct)}%`} />
      </div>
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <span className="mr-1 text-zinc-500">Exits</span>
        {reasons.length ? reasons.map(([k, n]) => <Tag key={k}>{`${REASON_LABEL[k]} ${n}`}</Tag>) : <span className="text-zinc-500">—</span>}
      </div>
      <div className="space-y-0.5 text-xs text-zinc-400">
        <div>
          <span className="text-zinc-500">Risk used: </span>
          {usedRisk ? `SL ${stopText(r.stop_loss)} · Target ${stopText(r.target)} · Trailing ${trailText(r.trailing)}` : "none (pure buy / sell rules)"}
        </div>
        {r.suggests && (
          <div>
            <span className="text-zinc-500">Strategy suggests: </span>
            <span className="text-sky-300">{r.suggests}</span>
          </div>
        )}
      </div>
      <a href={reportHref(r, settings)} target="_blank" rel="noopener" className="inline-block rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium on-accent hover:bg-emerald-500">
        Open full report ↗
      </a>
    </div>
  );
}

function BenchStat({ label, children, title }: { label: string; children: React.ReactNode; title?: string }) {
  return (
    <div className="min-w-0" title={title}>
      <div className="text-[10px] uppercase tracking-wide text-zinc-500">{label}</div>
      <div className="mt-0.5 text-sm font-semibold tabular-nums">{children}</div>
    </div>
  );
}

/** Buy & hold and Nifty 50 for the section, plus how many strategies beat buy & hold. */
export function BenchPanel({ benches, rows }: { benches: Bench[]; rows: ScanResult[] }) {
  const list = benches.filter((b) => b.buyHold);
  if (!list.length) return null;
  return (
    <div className="mb-4 grid grid-cols-1 gap-2" data-testid="buy-hold-row">
      {list.map((b) => {
        const bh = b.buyHold!;
        const mine = rows.filter((r) => r.timeframe === b.timeframe);
        const beat = mine.filter((r) => Number(r.return_pct) > Number(bh.return_pct)).length;
        return (
          <div key={b.timeframe} className="flex flex-wrap items-center gap-x-8 gap-y-3 rounded-xl border border-sky-500/25 bg-gradient-to-r from-sky-500/10 via-sky-500/5 to-transparent px-4 py-3">
            <div className="min-w-[8rem]">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-sky-400">Buy & hold · {b.timeframe}</div>
              <div className={`text-2xl font-bold tabular-nums ${tone(bh.return_pct)}`}>{pct(bh.return_pct)}</div>
            </div>
            <div className="grid basis-full grid-cols-2 gap-x-8 gap-y-3 sm:basis-auto sm:flex sm:flex-1 sm:flex-wrap sm:items-center">
              <BenchStat label="CAGR">
                <span className={tone(bh.cagr_pct)}>{pct(bh.cagr_pct)}</span>
              </BenchStat>
              <BenchStat label="Max drawdown">
                <span className="text-red-400">−{money(bh.max_drawdown_pct)}%</span>
              </BenchStat>
              <BenchStat label="Nifty 50" title={b.niftyPct === null ? "Nifty 50 history does not cover this whole period yet" : undefined}>
                {b.niftyPct === null ? <span className="text-xs font-normal text-zinc-500">not enough data</span> : <span className={tone(b.niftyPct)}>{pct(b.niftyPct)}</span>}
              </BenchStat>
              <BenchStat label="Strategies above it">
                <span className="text-zinc-200">{beat}</span> <span className="text-xs font-normal text-zinc-500">/ {mine.length}</span>
                <div className="mt-1 w-24">
                  <Meter value={beat} max={mine.length} className="bg-sky-500" />
                </div>
              </BenchStat>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Card({ r, i, open, onToggle, settings, scale, benchmark }: { r: ScanResult; i: number; open: boolean; onToggle: () => void; settings: ScanSettings; scale: number; benchmark: number | null }) {
  return (
    <li className={`min-w-0 rounded-xl border bg-zinc-950/40 ${i < 3 ? "border-zinc-700/80" : "border-zinc-800/80"}`}>
      <button type="button" onClick={onToggle} aria-expanded={open} className="w-full space-y-3 p-3 text-left">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 gap-2.5">
            <RankBadge i={i} />
            <span className="min-w-0 space-y-1">
              <span className="block truncate font-medium">{r.name}</span>
              <StrategyTags r={r} />
            </span>
          </div>
          <span className={`shrink-0 text-lg font-bold tabular-nums ${tone(r.return_pct)}`}>{pct(r.return_pct)}</span>
        </div>
        <ReturnBar value={Number(r.return_pct)} scale={scale} benchmark={benchmark} />
        <div className="grid grid-cols-3 gap-x-2 gap-y-2.5 text-xs sm:grid-cols-4">
          {[
            ["CAGR", pct(r.cagr_pct), tone(r.cagr_pct)],
            ["Win rate", r.trades ? `${money(r.win_rate_pct)}%` : "—", ""],
            ["Trades", String(r.trades), ""],
            ["Max DD", `−${money(r.max_drawdown_pct)}%`, "text-red-400"],
            ["After tax", pct(r.after_tax_return_pct), tone(r.after_tax_return_pct)],
            ["PF", pf(r), ""],
            ["Train 70%", pct(r.train_return_pct), tone(r.train_return_pct)],
          ].map(([k, v, c]) => (
            <div key={k} className="min-w-0">
              <div className="text-[10px] uppercase tracking-wide text-zinc-500">{k}</div>
              <div className={`truncate text-sm tabular-nums ${c}`}>{v}</div>
            </div>
          ))}
          <div className="min-w-0">
            <div className="text-[10px] uppercase tracking-wide text-zinc-500">Test 30%</div>
            <div className="text-sm">
              <TestValue r={r} />
            </div>
          </div>
        </div>
      </button>
      {open && (
        <div className="px-3 pb-3">
          <Detail r={r} settings={settings} />
        </div>
      )}
    </li>
  );
}

export function ScanTable({
  rows,
  settings,
  sort,
  desc,
  onSort,
  label,
  benchmark,
}: {
  rows: ScanResult[];
  settings: ScanSettings;
  sort: SortKey;
  desc: boolean;
  onSort: (k: SortKey) => void;
  label: string;
  benchmark: number | null;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const toggle = (k: string) => setOpen(open === k ? null : k);
  const scale = Math.max(1, ...rows.map((r) => Math.abs(Number(r.return_pct))), Math.abs(benchmark ?? 0));
  const ddMax = Math.max(1, ...rows.map((r) => Number(r.max_drawdown_pct)));
  const arrow = (k: SortKey) => (sort === k ? (desc ? " ↓" : " ↑") : "");

  if (!rows.length) return <p className="rounded-xl border border-dashed border-zinc-800 py-8 text-center text-sm text-zinc-500">No strategy matches the filters.</p>;
  return (
    <>
      {/* phones: cards */}
      <ul className="grid grid-cols-1 gap-2 md:grid-cols-2 lg:hidden" aria-label={label}>
        {rows.map((r, i) => (
          <Card key={r.key} r={r} i={i} open={open === r.key} onToggle={() => toggle(r.key)} settings={settings} scale={scale} benchmark={benchmark} />
        ))}
      </ul>

      {/* desktop: table */}
      <div className="hidden overflow-hidden rounded-xl border border-zinc-800/70 lg:block">
        <table className="w-full text-sm" aria-label={label}>
          <thead className="bg-zinc-900/60 text-[11px] uppercase tracking-wide text-zinc-500">
            <tr>
              <th scope="col" className="w-12 px-3 py-2.5 text-left font-medium">
                #
              </th>
              <th scope="col" className="px-2 py-2.5 text-left font-medium">
                <button type="button" onClick={() => onSort("name")} className={`uppercase hover:text-zinc-200 ${sort === "name" ? "text-zinc-200" : ""}`}>
                  Strategy{arrow("name")}
                </button>
              </th>
              {COLS.map((c) => (
                <th key={c.key} scope="col" className="whitespace-nowrap px-2 py-2.5 text-right font-medium" aria-sort={sort === c.key ? (desc ? "descending" : "ascending") : "none"}>
                  <button type="button" title={c.hint} onClick={() => onSort(c.key)} className={`uppercase hover:text-zinc-200 ${sort === c.key ? "text-zinc-200" : ""}`}>
                    {c.label}
                    {arrow(c.key)}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {rows.map((r, i) => (
              <Fragment key={r.key}>
                <tr
                  className={`cursor-pointer border-t border-zinc-800/60 transition-colors hover:bg-zinc-900/50 ${open === r.key ? "bg-zinc-900/50" : ""} ${i < 3 ? "bg-gradient-to-r from-emerald-500/[0.04] to-transparent" : ""}`}
                  onClick={() => toggle(r.key)}
                >
                  <td className="px-3 py-3 align-top">
                    <RankBadge i={i} />
                  </td>
                  <td className="max-w-[260px] px-2 py-3 align-top">
                    <button type="button" aria-expanded={open === r.key} className="flex w-full min-w-0 items-start gap-2 text-left">
                      <span className={`mt-0.5 text-zinc-500 transition-transform ${open === r.key ? "rotate-90" : ""}`}>›</span>
                      <span className="min-w-0 space-y-1">
                        <span className="block truncate font-medium leading-5">{r.name}</span>
                        <StrategyTags r={r} />
                      </span>
                    </button>
                  </td>
                  <td className={`${TD} w-36`}>
                    <div className={`font-semibold leading-5 ${tone(r.return_pct)}`}>{pct(r.return_pct)}</div>
                    <div className="mt-2">
                      <ReturnBar value={Number(r.return_pct)} scale={scale} benchmark={benchmark} />
                    </div>
                  </td>
                  <td className={`${TD} leading-5 ${tone(r.cagr_pct)}`}>{pct(r.cagr_pct)}</td>
                  <td className={`${TD} w-20`}>
                    <div className="leading-5">{r.trades ? `${money(r.win_rate_pct)}%` : "—"}</div>
                    <div className="ml-auto mt-2 w-12">
                      <Meter value={Number(r.win_rate_pct)} className="bg-emerald-500/80" />
                    </div>
                  </td>
                  <td className={`${TD} leading-5`}>{r.trades}</td>
                  <td className={`${TD} w-20`}>
                    <div className="leading-5 text-red-400">−{money(r.max_drawdown_pct)}%</div>
                    <div className="ml-auto mt-2 w-12">
                      <Meter value={Number(r.max_drawdown_pct)} max={ddMax} className="bg-red-500/70" />
                    </div>
                  </td>
                  <td className={`${TD} leading-5`}>{pf(r)}</td>
                  <td className={`${TD} leading-5 ${tone(r.after_tax_return_pct)}`}>{pct(r.after_tax_return_pct)}</td>
                  <td className={`${TD} leading-5 ${tone(r.train_return_pct)}`}>{pct(r.train_return_pct)}</td>
                  <td className={`${TD} pr-3 leading-5`}>
                    <TestValue r={r} />
                  </td>
                </tr>
                {open === r.key && (
                  <tr>
                    <td colSpan={COLS.length + 2} className="px-3 pb-3">
                      <Detail r={r} settings={settings} />
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-[11px] text-zinc-500">
        Bar: green = profit, red = loss{benchmark !== null ? ", dotted blue = buy & hold" : ""}. Train = first 70% of the period, Test = last 30%;{" "}
        <span className="text-violet-400">✓</span> = made money in both. Tap a row for details.
      </p>
    </>
  );
}
