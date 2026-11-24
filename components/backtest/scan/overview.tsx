"use client";

import { useState } from "react";

import { isHeldUp, reportHref, type ScanResult, type ScanSettings } from "@/lib/backtest/scan";
import type { Timeframe } from "@/lib/backtest/types";
import { money } from "@/lib/format";
import { Meter, pct, StrategyTags, tone } from "@/components/backtest/scan/ui";

function Spotlight({ best, buyHold, settings }: { best: ScanResult; buyHold: number | null; settings: ScanSettings }) {
  const edge = buyHold === null ? null : Number(best.return_pct) - buyHold;
  return (
    <div className="relative overflow-hidden rounded-2xl border border-emerald-500/30 bg-gradient-to-br from-emerald-500/15 via-zinc-950/80 to-zinc-950/60 p-4 sm:p-5">
      <div aria-hidden className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-emerald-500/20 blur-3xl" />
      <div className="relative">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">Best return</div>
        <h3 className="mt-1 truncate text-lg font-semibold">{best.name}</h3>
        <div className="mt-1">
          <StrategyTags r={best} />
        </div>
        <div className={`mt-3 text-4xl font-bold tabular-nums tracking-tight ${tone(best.return_pct)}`}>{pct(best.return_pct)}</div>
        {edge !== null && (
          <div className="mt-1 text-xs text-zinc-400">
            <span className={tone(edge)}>{pct(edge)}</span> vs buy & hold
          </div>
        )}
        <dl className="mt-4 grid grid-cols-4 gap-2 text-xs">
          {[
            ["CAGR", pct(best.cagr_pct), tone(best.cagr_pct)],
            ["Win rate", best.trades ? `${money(best.win_rate_pct)}%` : "—", ""],
            ["Max DD", `−${money(best.max_drawdown_pct)}%`, "text-red-400"],
            ["Trades", String(best.trades), ""],
          ].map(([k, v, c]) => (
            <div key={k} className="min-w-0">
              <dt className="text-[10px] uppercase tracking-wide text-zinc-500">{k}</dt>
              <dd className={`truncate font-semibold tabular-nums ${c}`}>{v}</dd>
            </div>
          ))}
        </dl>
        <a href={reportHref(best, settings)} target="_blank" rel="noopener" className="mt-4 inline-block rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium on-accent hover:bg-emerald-500">
          Open full report ↗
        </a>
      </div>
    </div>
  );
}

const W = 460;
const H = 230;
const PAD = { l: 42, r: 12, t: 12, b: 34 };

function niceStep(span: number): number {
  const raw = span / 5;
  const p = 10 ** Math.floor(Math.log10(raw || 1));
  return [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? raw;
}

/** Each strategy as a dot: further left = smaller drawdown, higher = more return. */
function RiskReturnMap({ rows, buyHold, buyHoldTf }: { rows: ScanResult[]; buyHold: number | null; buyHoldTf: Timeframe | null }) {
  const [hover, setHover] = useState<string | null>(null);
  const ys = rows.map((r) => Number(r.return_pct)).concat(buyHold ?? 0, 0);
  const yStep = niceStep(Math.max(...ys) - Math.min(...ys));
  const yMin = Math.floor(Math.min(...ys) / yStep) * yStep;
  const yMax = Math.ceil(Math.max(...ys) / yStep) * yStep || yStep;
  const xMaxRaw = Math.max(10, ...rows.map((r) => Number(r.max_drawdown_pct)));
  const xStep = niceStep(xMaxRaw);
  const xMax = Math.ceil(xMaxRaw / xStep) * xStep;
  const x = (v: number) => PAD.l + (v / xMax) * (W - PAD.l - PAD.r);
  const y = (v: number) => PAD.t + (1 - (v - yMin) / (yMax - yMin)) * (H - PAD.t - PAD.b);
  const yTicks = Array.from({ length: Math.round((yMax - yMin) / yStep) + 1 }, (_, i) => yMin + i * yStep);
  const xTicks = Array.from({ length: Math.round(xMax / xStep) + 1 }, (_, i) => i * xStep);
  const best = rows.reduce((a, b) => (Number(b.return_pct) > Number(a.return_pct) ? b : a), rows[0]);
  const hovered = rows.find((r) => r.key === hover);

  return (
    <div className="rounded-2xl border border-zinc-800/80 bg-zinc-950/60 p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold">Risk vs return</h3>
        <div className="flex flex-wrap gap-3 text-[11px] text-zinc-500">
          <span>
            <span className="text-emerald-400">●</span> profit
          </span>
          <span>
            <span className="text-red-400">●</span> loss
          </span>
          {buyHold !== null && (
            <span>
              <span className="text-sky-400">┄</span> buy & hold{buyHoldTf ? ` (${buyHoldTf})` : ""}
            </span>
          )}
        </div>
      </div>
      <p className="text-[11px] text-zinc-500">Top-left is best: high return with a small drawdown. Hover or tap a dot.</p>
      <div className="relative mt-2">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Return against maximum drawdown for each strategy">
          {yTicks.map((t) => (
            <g key={`y${t}`}>
              <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} className={t === 0 ? "stroke-zinc-600" : "stroke-zinc-800/70"} strokeWidth={1} />
              <text x={PAD.l - 6} y={y(t)} dy="0.32em" textAnchor="end" className="fill-zinc-500 text-[11px]">
                {t}%
              </text>
            </g>
          ))}
          {xTicks.map((t) => (
            <text key={`x${t}`} x={x(t)} y={H - PAD.b + 14} textAnchor="middle" className="fill-zinc-500 text-[11px]">
              {t === 0 ? "0" : `−${t}%`}
            </text>
          ))}
          <text x={(PAD.l + W - PAD.r) / 2} y={H - 4} textAnchor="middle" className="fill-zinc-500 text-[11px]">
            Max drawdown (smaller is better) →
          </text>
          {buyHold !== null && <line x1={PAD.l} x2={W - PAD.r} y1={y(buyHold)} y2={y(buyHold)} className="stroke-sky-400" strokeWidth={1.5} strokeDasharray="5 4" />}
          {rows.map((r) => {
            const cx = x(Number(r.max_drawdown_pct));
            const cy = y(Number(r.return_pct));
            const up = Number(r.return_pct) >= 0;
            const on = hover === r.key;
            return (
              <g key={r.key} onMouseEnter={() => setHover(r.key)} onMouseLeave={() => setHover(null)} onClick={() => setHover(on ? null : r.key)} className="cursor-pointer">
                <circle cx={cx} cy={cy} r={12} fill="transparent" />
                <circle cx={cx} cy={cy} r={on || r === best ? 6.5 : 5} className={`${up ? "fill-emerald-400" : "fill-red-400"} stroke-zinc-950`} strokeWidth={2} opacity={hover && !on ? 0.45 : 0.9} />
              </g>
            );
          })}
          {best && (
            <text
              x={x(Number(best.max_drawdown_pct)) + (x(Number(best.max_drawdown_pct)) > W * 0.65 ? -10 : 10)}
              y={y(Number(best.return_pct))}
              dy="0.32em"
              textAnchor={x(Number(best.max_drawdown_pct)) > W * 0.65 ? "end" : "start"}
              className="fill-zinc-300 text-[11px] font-medium"
            >
              {best.name.length > 26 ? `${best.name.slice(0, 25)}…` : best.name}
            </text>
          )}
        </svg>
        {hovered && (
          <div
            role="tooltip"
            className="pointer-events-none absolute z-10 w-56 rounded-lg border border-zinc-700 bg-zinc-950/95 p-2.5 text-xs shadow-xl"
            style={{
              left: `${Math.min(70, (x(Number(hovered.max_drawdown_pct)) / W) * 100)}%`,
              top: `${Math.max(0, (y(Number(hovered.return_pct)) / H) * 100 - 30)}%`,
            }}
          >
            <div className="font-medium text-zinc-100">{hovered.name}</div>
            <div className="mb-1 text-[10px] text-zinc-500">{hovered.timeframe}</div>
            <div className="flex justify-between">
              <span className="text-zinc-500">Return</span>
              <span className={`tabular-nums ${tone(hovered.return_pct)}`}>{pct(hovered.return_pct)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500">Max drawdown</span>
              <span className="tabular-nums text-zinc-200">−{money(hovered.max_drawdown_pct)}%</span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500">Trades · win rate</span>
              <span className="tabular-nums text-zinc-200">
                {hovered.trades} · {money(hovered.win_rate_pct)}%
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Tile({ label, n, of, hint, bar }: { label: string; n: number; of: number; hint: string; bar: string }) {
  return (
    <div className="rounded-2xl border border-zinc-800/80 bg-zinc-950/60 p-3 sm:p-4">
      <div className="flex items-baseline justify-between gap-2">
        <span className="truncate text-[10px] uppercase tracking-wide text-zinc-500 sm:text-[11px]">{label}</span>
        <span className="hidden text-xs tabular-nums text-zinc-500 sm:inline">{of ? Math.round((n / of) * 100) : 0}%</span>
      </div>
      <div className="mt-1 text-xl font-semibold tabular-nums">
        {n} <span className="text-sm font-normal text-zinc-500">/ {of}</span>
      </div>
      <div className="mt-2">
        <Meter value={n} max={of} className={bar} />
      </div>
      <div className="mt-1.5 hidden truncate text-[11px] text-zinc-500 sm:block">{hint}</div>
    </div>
  );
}

export function ScanOverview({
  rows,
  buyHold,
  settings,
}: {
  rows: ScanResult[];
  buyHold: Partial<Record<Timeframe, number>>;
  settings: ScanSettings;
}) {
  if (!rows.length) return null;
  const best = rows.reduce((a, b) => (Number(b.return_pct) > Number(a.return_pct) ? b : a));
  const mainTf = (["1D", "1W"] as Timeframe[]).find((t) => buyHold[t] !== undefined) ?? null;
  const main = mainTf ? buyHold[mainTf]! : null;
  const withBench = rows.filter((r) => buyHold[r.timeframe] !== undefined);
  const beat = withBench.filter((r) => Number(r.return_pct) > buyHold[r.timeframe]!).length;
  const profitable = rows.filter((r) => Number(r.return_pct) > 0).length;
  const held = rows.filter(isHeldUp).length;
  return (
    <div className="space-y-3">
      <div className="grid gap-3 lg:grid-cols-5">
        <div className="lg:col-span-2">
          <Spotlight best={best} buyHold={buyHold[best.timeframe] ?? null} settings={settings} />
        </div>
        <div className="lg:col-span-3">
          <RiskReturnMap rows={rows} buyHold={main} buyHoldTf={mainTf} />
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <Tile label="Profitable" n={profitable} of={rows.length} hint="made money after charges" bar="bg-emerald-500" />
        <Tile label="Beat buy & hold" n={beat} of={withBench.length} hint={withBench.length ? "swing strategies above buy & hold" : "no buy & hold for intraday"} bar="bg-sky-500" />
        <Tile label="Held up in test" n={held} of={rows.length} hint="profit in both the first 70% and last 30%" bar="bg-violet-500" />
      </div>
    </div>
  );
}
