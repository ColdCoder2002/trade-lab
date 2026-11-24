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
  { key: "test", label: "Train → Test", hint: "Return in the first 70% → the last 30% of the period (sorts by test)" },
];

const pf = (r: ScanResult) => (r.profit_factor === null ? (r.wins ? "∞" : "—") : money(r.profit_factor));

function TrainTest({ r }: { r: ScanResult }) {
  return (
    <span className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap tabular-nums">
      <span className={tone(r.train_return_pct)}>{pct(r.train_return_pct)}</span>
      <span className="text-zinc-600">→</span>
      <span className={tone(r.test_return_pct)}>{pct(r.test_return_pct)}</span>
      {isHeldUp(r) && (
        <span title="Profit in both parts" className="rounded bg-violet-500/15 px-1 text-[10px] font-semibold text-violet-400">
          ✓
        </span>
      )}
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

/** Buy & hold and Nifty 50 for the section, plus how many strategies beat buy & hold. */
export function BenchPanel({ benches, rows }: { benches: Bench[]; rows: ScanResult[] }) {
  const list = benches.filter((b) => b.buyHold);
  if (!list.length) return null;
  return (
    <div className="mb-4 grid gap-2" data-testid="buy-hold-row">
      {list.map((b) => {
        const bh = b.buyHold!;
        const mine = rows.filter((r) => r.timeframe === b.timeframe);
        const beat = mine.filter((r) => Number(r.return_pct) > Number(bh.return_pct)).length;
        return (
          <div key={b.timeframe} className="grid gap-3 rounded-xl border border-sky-500/25 bg-gradient-to-r from-sky-500/10 via-sky-500/5 to-transparent p-3 sm:grid-cols-[auto_1fr] sm:items-center sm:gap-6">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-sky-400">Buy & hold · {b.timeframe}</div>
              <div className={`text-2xl font-bold tabular-nums ${tone(bh.return_pct)}`}>{pct(bh.return_pct)}</div>
            </div>
            <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-xs sm:grid-cols-4">
              <div>
                <div className="text-[10px] uppercase tracking-wide text-zinc-500">CAGR</div>
                <div className={`font-semibold tabular-nums ${tone(bh.cagr_pct)}`}>{pct(bh.cagr_pct)}</div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wide text-zinc-500">Max drawdown</div>
                <div className="font-semibold tabular-nums text-red-400">−{money(bh.max_drawdown_pct)}%</div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wide text-zinc-500">Nifty 50</div>
                <div className={`font-semibold tabular-nums ${tone(b.niftyPct)}`}>{pct(b.niftyPct)}</div>
              </div>
              <div className="min-w-0">
                <div className="text-[10px] uppercase tracking-wide text-zinc-500">Strategies above it</div>
                <div className="font-semibold tabular-nums text-zinc-200">
                  {beat} <span className="font-normal text-zinc-500">/ {mine.length}</span>
                </div>
                <div className="mt-1 max-w-32">
                  <Meter value={beat} max={mine.length} className="bg-sky-500" />
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Card({ r, i, open, onToggle, settings, scale, benchmark }: { r: ScanResult; i: number; open: boolean; onToggle: () => void; settings: ScanSettings; scale: number; benchmark: number | null }) {
  return (
    <li className={`rounded-xl border bg-zinc-950/40 ${i < 3 ? "border-zinc-700/80" : "border-zinc-800/80"}`}>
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
        <div className="grid grid-cols-3 gap-2 text-xs">
          {[
            ["CAGR", pct(r.cagr_pct), tone(r.cagr_pct)],
            ["Win rate", r.trades ? `${money(r.win_rate_pct)}%` : "—", ""],
            ["Trades", String(r.trades), ""],
            ["Max DD", `−${money(r.max_drawdown_pct)}%`, "text-red-400"],
            ["After tax", pct(r.after_tax_return_pct), tone(r.after_tax_return_pct)],
            ["PF", pf(r), ""],
          ].map(([k, v, c]) => (
            <div key={k} className="min-w-0">
              <div className="text-[10px] uppercase tracking-wide text-zinc-500">{k}</div>
              <div className={`truncate text-sm tabular-nums ${c}`}>{v}</div>
            </div>
          ))}
        </div>
        <div className="flex items-center justify-between text-xs">
          <span className="text-[10px] uppercase tracking-wide text-zinc-500">Train → test</span>
          <TrainTest r={r} />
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
  const arrow = (k: SortKey) => (sort === k || (k === "test" && sort === "train") ? (desc ? " ↓" : " ↑") : "");

  if (!rows.length) return <p className="rounded-xl border border-dashed border-zinc-800 py-8 text-center text-sm text-zinc-500">No strategy matches the filters.</p>;
  return (
    <>
      {/* phones: cards */}
      <ul className="space-y-2 md:hidden" aria-label={label}>
        {rows.map((r, i) => (
          <Card key={r.key} r={r} i={i} open={open === r.key} onToggle={() => toggle(r.key)} settings={settings} scale={scale} benchmark={benchmark} />
        ))}
      </ul>

      {/* desktop: table */}
      <div className="hidden overflow-hidden rounded-xl border border-zinc-800/70 md:block">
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
                  <button type="button" title={c.hint} onClick={() => onSort(c.key)} className={`uppercase hover:text-zinc-200 ${sort === c.key || (c.key === "test" && sort === "train") ? "text-zinc-200" : ""}`}>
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
                  <td className="px-3 py-3">
                    <RankBadge i={i} />
                  </td>
                  <td className="max-w-[300px] px-2 py-3">
                    <button type="button" aria-expanded={open === r.key} className="flex w-full min-w-0 items-center gap-2 text-left">
                      <span className={`text-zinc-500 transition-transform ${open === r.key ? "rotate-90" : ""}`}>›</span>
                      <span className="min-w-0 space-y-1">
                        <span className="block truncate font-medium">{r.name}</span>
                        <StrategyTags r={r} />
                      </span>
                    </button>
                  </td>
                  <td className="w-40 px-2 py-3 text-right">
                    <div className={`font-semibold ${tone(r.return_pct)}`}>{pct(r.return_pct)}</div>
                    <div className="mt-1.5">
                      <ReturnBar value={Number(r.return_pct)} scale={scale} benchmark={benchmark} />
                    </div>
                  </td>
                  <td className={`px-2 py-3 text-right ${tone(r.cagr_pct)}`}>{pct(r.cagr_pct)}</td>
                  <td className="w-24 px-2 py-3 text-right">
                    <div>{r.trades ? `${money(r.win_rate_pct)}%` : "—"}</div>
                    <div className="ml-auto mt-1.5 w-14">
                      <Meter value={Number(r.win_rate_pct)} className="bg-emerald-500/80" />
                    </div>
                  </td>
                  <td className="px-2 py-3 text-right">{r.trades}</td>
                  <td className="w-24 px-2 py-3 text-right">
                    <div className="text-red-400">−{money(r.max_drawdown_pct)}%</div>
                    <div className="ml-auto mt-1.5 w-14">
                      <Meter value={Number(r.max_drawdown_pct)} max={ddMax} className="bg-red-500/70" />
                    </div>
                  </td>
                  <td className="px-2 py-3 text-right">{pf(r)}</td>
                  <td className={`px-2 py-3 text-right ${tone(r.after_tax_return_pct)}`}>{pct(r.after_tax_return_pct)}</td>
                  <td className="px-3 py-3 text-right">
                    <TrainTest r={r} />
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
        Bar: green = profit, red = loss{benchmark !== null ? ", dotted blue = buy & hold" : ""}. Train → Test = return in the first 70% → last 30% of the period;{" "}
        <span className="text-violet-400">✓</span> = profit in both. Tap a row for details.
      </p>
    </>
  );
}
