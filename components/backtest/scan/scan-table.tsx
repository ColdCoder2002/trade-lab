"use client";

import { Fragment, useState } from "react";

import { CATEGORY_LABEL, REASON_LABEL, stopText, trailText } from "@/lib/backtest/form";
import { holdLabel } from "@/lib/backtest/report";
import { reportHref, type Bench, type ScanResult, type ScanSettings, type SortKey } from "@/lib/backtest/scan";
import type { ExitReason } from "@/lib/backtest/types";
import { money, rupees } from "@/lib/format";

export const tone = (v: string | null) => (v === null ? "text-zinc-500" : Number(v) >= 0 ? "text-emerald-400" : "text-red-400");
export const pct = (v: string | null) => (v === null ? "—" : `${Number(v) >= 0 ? "+" : ""}${money(v)}%`);

type Col = { key: SortKey; label: string; hint: string };
export const COLS: Col[] = [
  { key: "return", label: "Return", hint: "Net return after charges over the whole period" },
  { key: "cagr", label: "CAGR", hint: "Yearly growth rate" },
  { key: "trades", label: "Trades", hint: "Number of trades" },
  { key: "win_rate", label: "Win %", hint: "Share of trades that made money" },
  { key: "max_dd", label: "Max DD", hint: "Biggest fall from a peak in equity" },
  { key: "profit_factor", label: "PF", hint: "Profit factor: gross profit / gross loss (above 1 = profitable)" },
  { key: "after_tax", label: "After tax", hint: "Return after estimated income tax" },
  { key: "train", label: "Train", hint: "Return in the first 70% of the period" },
  { key: "test", label: "Test", hint: "Return in the last 30% of the period" },
];

const MEDAL = ["🥇", "🥈", "🥉"];

function Rank({ i }: { i: number }) {
  return i < 3 ? <span aria-label={`Rank ${i + 1}`}>{MEDAL[i]}</span> : <span className="text-zinc-500">{i + 1}</span>;
}

/** Return with a bar: green right of zero, red left; the dashed line is buy & hold. */
function ReturnBar({ value, scale, benchmark }: { value: string; scale: number; benchmark: number | null }) {
  const v = Number(value);
  const w = scale ? Math.min(50, (Math.abs(v) / scale) * 50) : 0;
  const mark = benchmark !== null && scale ? 50 + Math.max(-50, Math.min(50, (benchmark / scale) * 50)) : null;
  return (
    <div className="relative h-1.5 w-full rounded-full bg-zinc-800/70" aria-hidden>
      <div className={`absolute top-0 h-full rounded-full ${v >= 0 ? "bg-emerald-500/80" : "bg-red-500/80"}`} style={v >= 0 ? { left: "50%", width: `${w}%` } : { right: "50%", width: `${w}%` }} />
      <div className="absolute -top-0.5 left-1/2 h-2.5 w-px bg-zinc-600" />
      {mark !== null && <div className="absolute -top-1 h-3.5 border-l border-dashed border-sky-400" style={{ left: `${mark}%` }} />}
    </div>
  );
}

function Detail({ r, settings }: { r: ScanResult; settings: ScanSettings }) {
  const intraday = r.timeframe === "1h" || r.timeframe === "15m";
  const h = r.hold;
  const hold = intraday
    ? `${money(h.avg_bars)} candles (shortest ${h.min_bars}, longest ${h.max_bars})`
    : `${holdLabel(Math.round(Number(h.avg_days)))} (shortest ${holdLabel(h.min_days)}, longest ${holdLabel(h.max_days)})`;
  const reasons = (Object.entries(r.exit_reasons) as [ExitReason, number][]).sort((a, b) => b[1] - a[1]);
  const usedRisk = r.stop_loss || r.target || r.trailing;
  const items: [string, React.ReactNode][] = [
    ["Wins / losses", `${r.wins} / ${r.losses}${r.open_trades ? ` (+${r.open_trades} still open)` : ""}`],
    ["Best trade", <span key="b" className={tone(r.best)}>{`${rupees(r.best, true)} (${pct(r.best_pct)})`}</span>],
    ["Worst trade", <span key="w" className={tone(r.worst)}>{`${rupees(r.worst, true)} (${pct(r.worst_pct)})`}</span>],
    ["Avg win / loss", `${rupees(r.avg_win)} / ${rupees(r.avg_loss)}`],
    ["Holding", r.trades ? hold : "—"],
    ["Exits", reasons.length ? reasons.map(([k, n]) => `${REASON_LABEL[k]} ${n}`).join(" · ") : "—"],
    ["Net P&L", <span key="p" className={tone(r.net_pnl)}>{rupees(r.net_pnl, true)}</span>],
    ["Charges · tax (est.)", `${rupees(r.charges)} · ${rupees(r.tax)}`],
    ["Sharpe · time in market", `${r.sharpe.toFixed(2)} · ${money(r.exposure_pct)}%`],
    ["Risk used", usedRisk ? `SL ${stopText(r.stop_loss)} · Target ${stopText(r.target)} · Trailing ${trailText(r.trailing)}` : "none (pure buy / sell rules)"],
  ];
  if (r.suggests) items.push(["Strategy suggests", r.suggests]);
  return (
    <div className="space-y-3 rounded-xl bg-zinc-900/50 p-3">
      <dl className="grid gap-x-8 gap-y-1.5 text-xs sm:grid-cols-2">
        {items.map(([k, v]) => (
          <div key={k} className="flex min-w-0 justify-between gap-3">
            <dt className="shrink-0 text-zinc-500">{k}</dt>
            <dd className="min-w-0 text-right tabular-nums text-zinc-200">{v}</dd>
          </div>
        ))}
      </dl>
      <a href={reportHref(r, settings)} target="_blank" rel="noopener" className="inline-block rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium on-accent hover:bg-emerald-500">
        Open full report ↗
      </a>
    </div>
  );
}

function BenchStrip({ benches }: { benches: Bench[] }) {
  if (!benches.length) return null;
  return (
    <div className="mb-3 flex flex-wrap gap-2" data-testid="buy-hold-row">
      {benches.map((b) => (
        <div key={b.timeframe} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 rounded-xl border border-sky-800/40 bg-sky-500/5 px-3 py-2 text-xs">
          <span className="font-medium text-sky-300">Buy & hold · {b.timeframe}</span>
          {b.buyHold && (
            <>
              <span>
                Return <span className={`font-semibold tabular-nums ${tone(b.buyHold.return_pct)}`}>{pct(b.buyHold.return_pct)}</span>
              </span>
              <span>
                CAGR <span className={`tabular-nums ${tone(b.buyHold.cagr_pct)}`}>{pct(b.buyHold.cagr_pct)}</span>
              </span>
              <span>
                Max DD <span className="tabular-nums text-red-400">-{money(b.buyHold.max_drawdown_pct)}%</span>
              </span>
            </>
          )}
          {b.niftyPct !== null && (
            <span>
              Nifty 50 <span className={`tabular-nums ${tone(b.niftyPct)}`}>{pct(b.niftyPct)}</span>
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

function Stat({ label, value, className = "" }: { label: string; value: string; className?: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[10px] uppercase tracking-wide text-zinc-500">{label}</div>
      <div className={`truncate text-sm tabular-nums ${className}`}>{value}</div>
    </div>
  );
}

function Card({ r, i, open, onToggle, settings, scale, benchmark }: { r: ScanResult; i: number; open: boolean; onToggle: () => void; settings: ScanSettings; scale: number; benchmark: number | null }) {
  return (
    <li className="rounded-xl border border-zinc-800/80 bg-zinc-950/40">
      <button type="button" onClick={onToggle} aria-expanded={open} className="w-full space-y-2.5 p-3 text-left">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 gap-2">
            <span className="w-6 shrink-0 text-center text-sm">
              <Rank i={i} />
            </span>
            <span className="min-w-0">
              <span className="block truncate font-medium">{r.name}</span>
              <span className="block truncate text-[11px] text-zinc-500">
                {r.timeframe} · {CATEGORY_LABEL[r.category]}
                {r.side === "short" ? " · Short" : ""}
              </span>
            </span>
          </div>
          <span className={`shrink-0 text-lg font-semibold tabular-nums ${tone(r.return_pct)}`}>{pct(r.return_pct)}</span>
        </div>
        <ReturnBar value={r.return_pct} scale={scale} benchmark={benchmark} />
        <div className="grid grid-cols-3 gap-2">
          <Stat label="CAGR" value={pct(r.cagr_pct)} className={tone(r.cagr_pct)} />
          <Stat label="Trades" value={`${r.trades}`} />
          <Stat label="Win %" value={r.trades ? `${money(r.win_rate_pct)}%` : "—"} />
          <Stat label="Max DD" value={`-${money(r.max_drawdown_pct)}%`} className="text-red-400" />
          <Stat label="After tax" value={pct(r.after_tax_return_pct)} className={tone(r.after_tax_return_pct)} />
          <Stat label="Test 30%" value={pct(r.test_return_pct)} className={tone(r.test_return_pct)} />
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
  benches,
  settings,
  sort,
  desc,
  onSort,
  label,
}: {
  rows: ScanResult[];
  benches: Bench[];
  settings: ScanSettings;
  sort: SortKey;
  desc: boolean;
  onSort: (k: SortKey) => void;
  label: string;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const toggle = (k: string) => setOpen(open === k ? null : k);
  const scale = Math.max(1, ...rows.map((r) => Math.abs(Number(r.return_pct))));
  const bh = benches.find((b) => b.buyHold)?.buyHold;
  const benchmark = bh ? Number(bh.return_pct) : null;
  const arrow = (k: SortKey) => (sort === k ? (desc ? " ↓" : " ↑") : "");

  return (
    <>
      <BenchStrip benches={benches} />
      {!rows.length && <p className="py-6 text-center text-xs text-zinc-500">No strategy matches the filters.</p>}

      {/* phones: cards */}
      {rows.length > 0 && (
        <ul className="space-y-2 md:hidden" aria-label={label}>
          {rows.map((r, i) => (
            <Card key={r.key} r={r} i={i} open={open === r.key} onToggle={() => toggle(r.key)} settings={settings} scale={scale} benchmark={benchmark} />
          ))}
        </ul>
      )}

      {/* desktop: table */}
      {rows.length > 0 && (
        <div className="hidden md:block">
          <table className="w-full text-sm" aria-label={label}>
            <thead className="text-[11px] uppercase tracking-wide text-zinc-500">
              <tr className="border-b border-zinc-800">
                <th scope="col" className="w-10 px-2 py-2 text-left font-medium">
                  #
                </th>
                <th scope="col" className="px-2 py-2 text-left font-medium">
                  <button type="button" onClick={() => onSort("name")} className={`uppercase hover:text-zinc-200 ${sort === "name" ? "text-zinc-200" : ""}`}>
                    Strategy{arrow("name")}
                  </button>
                </th>
                {COLS.map((c) => (
                  <th key={c.key} scope="col" className="whitespace-nowrap px-2 py-2 text-right font-medium" aria-sort={sort === c.key ? (desc ? "descending" : "ascending") : "none"}>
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
                  <tr className={`cursor-pointer border-b border-zinc-800/50 transition-colors hover:bg-zinc-900/60 ${open === r.key ? "bg-zinc-900/60" : ""}`} onClick={() => toggle(r.key)}>
                    <td className="px-2 py-2.5 text-center text-sm">
                      <Rank i={i} />
                    </td>
                    <td className="max-w-[280px] px-2 py-2.5">
                      <button type="button" aria-expanded={open === r.key} className="flex w-full min-w-0 items-center gap-2 text-left">
                        <span className={`text-zinc-500 transition-transform ${open === r.key ? "rotate-90" : ""}`}>›</span>
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{r.name}</span>
                          <span className="block truncate text-[11px] text-zinc-500">
                            {r.timeframe} · {CATEGORY_LABEL[r.category]}
                            {r.side === "short" ? " · Short" : ""}
                          </span>
                        </span>
                      </button>
                    </td>
                    <td className="w-40 px-2 py-2.5 text-right">
                      <div className={`font-semibold ${tone(r.return_pct)}`}>{pct(r.return_pct)}</div>
                      <div className="mt-1">
                        <ReturnBar value={r.return_pct} scale={scale} benchmark={benchmark} />
                      </div>
                    </td>
                    <td className={`px-2 py-2.5 text-right ${tone(r.cagr_pct)}`}>{pct(r.cagr_pct)}</td>
                    <td className="px-2 py-2.5 text-right">{r.trades}</td>
                    <td className="px-2 py-2.5 text-right">{r.trades ? `${money(r.win_rate_pct)}%` : "—"}</td>
                    <td className="px-2 py-2.5 text-right text-red-400">-{money(r.max_drawdown_pct)}%</td>
                    <td className="px-2 py-2.5 text-right">{r.profit_factor === null ? (r.wins ? "∞" : "—") : money(r.profit_factor)}</td>
                    <td className={`px-2 py-2.5 text-right ${tone(r.after_tax_return_pct)}`}>{pct(r.after_tax_return_pct)}</td>
                    <td className={`px-2 py-2.5 text-right ${tone(r.train_return_pct)}`}>{pct(r.train_return_pct)}</td>
                    <td className={`px-2 py-2.5 text-right ${tone(r.test_return_pct)}`}>{pct(r.test_return_pct)}</td>
                  </tr>
                  {open === r.key && (
                    <tr className="border-b border-zinc-800/50">
                      <td colSpan={COLS.length + 2} className="px-2 py-2">
                        <Detail r={r} settings={settings} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > 0 && (
        <p className="mt-3 text-[11px] text-zinc-500">
          Bar: green = profit, red = loss{benchmark !== null ? ", dashed blue line = buy & hold" : ""}. Train = first 70% of the period, Test = last 30%. PF = profit factor. Tap a row for details.
        </p>
      )}
    </>
  );
}
