"use client";

import { Fragment, useState } from "react";

import { CATEGORY_LABEL, REASON_LABEL, TRAIL_LABEL } from "@/lib/backtest/form";
import { holdLabel } from "@/lib/backtest/report";
import { reportHref, type Bench, type ScanResult, type ScanSettings, type SortKey } from "@/lib/backtest/scan";
import type { ExitReason, Stop, Trailing } from "@/lib/backtest/types";
import type { Term } from "@/lib/backtest/glossary";
import { money, rupees } from "@/lib/format";
import { Info } from "@/components/backtest/info";

const tone = (v: string | null) => (v === null ? "text-zinc-500" : Number(v) >= 0 ? "text-emerald-400" : "text-red-400");
const pct = (v: string | null) => (v === null ? "—" : `${Number(v) >= 0 ? "+" : ""}${money(v)}%`);

type Col = { key: SortKey; label: string; term?: Term };
const COLS: Col[] = [
  { key: "return", label: "Return", term: "netReturn" },
  { key: "cagr", label: "CAGR", term: "cagr" },
  { key: "trades", label: "Trades", term: "trades" },
  { key: "win_rate", label: "Win %", term: "winRate" },
  { key: "max_dd", label: "Max DD", term: "maxDrawdown" },
  { key: "profit_factor", label: "PF", term: "profitFactor" },
  { key: "after_tax", label: "After tax", term: "afterTax" },
  { key: "train", label: "Train 70%", term: "testReturn" },
  { key: "test", label: "Test 30%", term: "testReturn" },
];

export function stopText(s: Stop | null): string {
  if (!s) return "off";
  if (s.kind === "pct") return `${s.value}%`;
  if (s.kind === "points") return `₹${s.value}`;
  return `${s.value} × ATR(${s.atr_period ?? 14})`;
}

export function trailText(t: Trailing | null): string {
  if (!t) return "off";
  const from = t.activation_pct ? ` from +${t.activation_pct}%` : "";
  switch (t.kind) {
    case "pct":
      return `${t.value}%${from}`;
    case "points":
      return `₹${t.value}${from}`;
    case "atr":
      return `${t.value} × ATR(${t.atr_period})${from}`;
    case "indicator_exit":
      return `close below ${t.ma.toUpperCase()} ${t.period}`;
    case "indicator_level":
      return `${t.level === "psar" ? "PSAR" : "Supertrend"} line`;
    case "step":
      return `${TRAIL_LABEL.step} +${t.value}% → +${t.lift}%`;
  }
}

function SortHead({ col, sort, desc, onSort }: { col: Col; sort: SortKey; desc: boolean; onSort: (k: SortKey) => void }) {
  const active = sort === col.key;
  return (
    <th scope="col" className="whitespace-nowrap px-2 py-2 text-right font-medium" aria-sort={active ? (desc ? "descending" : "ascending") : "none"}>
      <span className="inline-flex items-center gap-1">
        <button type="button" onClick={() => onSort(col.key)} className={`hover:text-zinc-100 ${active ? "text-zinc-100" : ""}`}>
          {col.label}
          {active ? (desc ? " ↓" : " ↑") : ""}
        </button>
        {col.term && <Info term={col.term} label={col.label} />}
      </span>
    </th>
  );
}

function Detail({ r, settings }: { r: ScanResult; settings: ScanSettings }) {
  const intraday = r.timeframe === "1h" || r.timeframe === "15m";
  const h = r.hold;
  const hold = intraday
    ? `${money(h.avg_bars)} candles (shortest ${h.min_bars}, longest ${h.max_bars})`
    : `${holdLabel(Math.round(Number(h.avg_days)))} (shortest ${holdLabel(h.min_days)}, longest ${holdLabel(h.max_days)})`;
  const reasons = (Object.entries(r.exit_reasons) as [ExitReason, number][]).sort((a, b) => b[1] - a[1]);
  const items: [string, React.ReactNode][] = [
    ["Wins / losses", `${r.wins} / ${r.losses}${r.open_trades ? ` (+${r.open_trades} still open)` : ""}`],
    ["Best trade", <span key="b" className={tone(r.best)}>{`${rupees(r.best, true)} (${pct(r.best_pct)})`}</span>],
    ["Worst trade", <span key="w" className={tone(r.worst)}>{`${rupees(r.worst, true)} (${pct(r.worst_pct)})`}</span>],
    ["Avg win / loss", `${rupees(r.avg_win)} / ${rupees(r.avg_loss)}`],
    ["Holding", r.trades ? hold : "—"],
    ["Exits", reasons.length ? reasons.map(([k, n]) => `${REASON_LABEL[k]} ${n}`).join(" · ") : "—"],
    ["Net P&L", <span key="p" className={tone(r.net_pnl)}>{rupees(r.net_pnl, true)}</span>],
    ["Charges", rupees(r.charges)],
    ["Tax (est.)", rupees(r.tax)],
    ["Sharpe / exposure", `${r.sharpe.toFixed(2)} / ${money(r.exposure_pct)}%`],
    ["Risk used", `SL ${stopText(r.stop_loss)} · Target ${stopText(r.target)} · Trailing ${trailText(r.trailing)}`],
  ];
  return (
    <div className="space-y-3 bg-zinc-900/40 px-3 py-3">
      <dl className="grid gap-x-6 gap-y-1.5 text-xs sm:grid-cols-2">
        {items.map(([k, v]) => (
          <div key={k} className="flex min-w-0 justify-between gap-3">
            <dt className="shrink-0 text-zinc-500">{k}</dt>
            <dd className="min-w-0 text-right tabular-nums text-zinc-200">{v}</dd>
          </div>
        ))}
      </dl>
      <a
        href={reportHref(r, settings)}
        target="_blank"
        rel="noopener"
        className="inline-block rounded-md border border-zinc-700 px-3 py-1 text-xs hover:bg-zinc-900"
      >
        Open full report ↗
      </a>
    </div>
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
  const withBuyHold = benches.filter((b) => b.buyHold);
  return (
    <div className="-mx-4 overflow-x-auto sm:mx-0">
      <table className="w-full min-w-[860px] text-sm" aria-label={label}>
        <thead className="text-xs text-zinc-400">
          <tr className="border-b border-zinc-800">
            <th scope="col" className="w-8 px-2 py-2 text-left font-medium">
              #
            </th>
            <th scope="col" className="px-2 py-2 text-left font-medium">
              <button type="button" onClick={() => onSort("name")} className={`hover:text-zinc-100 ${sort === "name" ? "text-zinc-100" : ""}`}>
                Strategy{sort === "name" ? (desc ? " ↓" : " ↑") : ""}
              </button>
            </th>
            {COLS.map((c) => (
              <SortHead key={c.key} col={c} sort={sort} desc={desc} onSort={onSort} />
            ))}
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {withBuyHold.map((b) => (
            <tr key={`bh-${b.timeframe}`} className="border-b border-zinc-800/60 bg-sky-500/5 text-xs" data-testid="buy-hold-row">
              <td className="px-2 py-2 text-zinc-500">—</td>
              <td className="px-2 py-2">
                <span className="font-medium text-sky-300">Buy & hold</span> <span className="text-zinc-500">· {b.timeframe}</span>
                <Info term="buyHold" label="Buy & hold" />
                {b.niftyPct !== null && <span className="ml-2 text-zinc-500">Nifty 50 {pct(b.niftyPct)}</span>}
              </td>
              <td className={`px-2 py-2 text-right ${tone(b.buyHold!.return_pct)}`}>{pct(b.buyHold!.return_pct)}</td>
              <td className={`px-2 py-2 text-right ${tone(b.buyHold!.cagr_pct)}`}>{pct(b.buyHold!.cagr_pct)}</td>
              <td className="px-2 py-2 text-right text-zinc-500">1</td>
              <td className="px-2 py-2 text-right text-zinc-500">—</td>
              <td className="px-2 py-2 text-right text-red-400">-{money(b.buyHold!.max_drawdown_pct)}%</td>
              <td colSpan={4} className="px-2 py-2 text-right text-zinc-500">
                the bar to beat
              </td>
            </tr>
          ))}
          {rows.map((r, i) => (
            <Fragment key={r.key}>
              <tr
                className={`cursor-pointer border-b border-zinc-800/60 hover:bg-zinc-900/60 ${open === r.key ? "bg-zinc-900/60" : ""}`}
                onClick={() => setOpen(open === r.key ? null : r.key)}
              >
                <td className="px-2 py-2 text-xs text-zinc-500">{i + 1}</td>
                <td className="max-w-[260px] px-2 py-2">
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
                <td className={`px-2 py-2 text-right font-medium ${tone(r.return_pct)}`}>{pct(r.return_pct)}</td>
                <td className={`px-2 py-2 text-right ${tone(r.cagr_pct)}`}>{pct(r.cagr_pct)}</td>
                <td className="px-2 py-2 text-right">{r.trades}</td>
                <td className="px-2 py-2 text-right">{r.trades ? `${money(r.win_rate_pct)}%` : "—"}</td>
                <td className="px-2 py-2 text-right text-red-400">-{money(r.max_drawdown_pct)}%</td>
                <td className="px-2 py-2 text-right">{r.profit_factor === null ? (r.wins ? "∞" : "—") : money(r.profit_factor)}</td>
                <td className={`px-2 py-2 text-right ${tone(r.after_tax_return_pct)}`}>{pct(r.after_tax_return_pct)}</td>
                <td className={`px-2 py-2 text-right ${tone(r.train_return_pct)}`}>{pct(r.train_return_pct)}</td>
                <td className={`px-2 py-2 text-right ${tone(r.test_return_pct)}`}>{pct(r.test_return_pct)}</td>
              </tr>
              {open === r.key && (
                <tr className="border-b border-zinc-800/60">
                  <td colSpan={COLS.length + 2} className="p-0">
                    <Detail r={r} settings={settings} />
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
          {!rows.length && (
            <tr>
              <td colSpan={COLS.length + 2} className="px-2 py-6 text-center text-xs text-zinc-500">
                No strategy matches the filters.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
