"use client";

import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { ApiError, endpoints } from "@/lib/api";
import { PERIOD_LABEL } from "@/lib/backtest/form";
import {
  activeFilters,
  applyFilters,
  benchOf,
  buyHoldBy,
  coverage,
  DEFAULT_FILTERS,
  loadScan,
  planBatches,
  sameSettings,
  saveScan,
  SCAN_TIMEFRAMES,
  sectionOf,
  settingsFrom,
  sortRows,
  toResults,
  type Bench,
  type Filters,
  type ScanResult,
  type ScanSettings,
  type SortKey,
} from "@/lib/backtest/scan";
import type { BacktestOptions, Period, Strategy, Timeframe } from "@/lib/backtest/types";
import { Card, Page, RequireLogin, Spinner } from "@/components/auth/require-login";
import { Label, Segmented, Select, TextInput } from "@/components/backtest/fields";
import { Info } from "@/components/backtest/info";
import { ScanFilters } from "@/components/backtest/scan/scan-filters";
import { ScanOverview } from "@/components/backtest/scan/overview";
import { BenchPanel, ScanTable } from "@/components/backtest/scan/scan-table";
import { SymbolField } from "@/components/backtest/setup-panel";
import { istLabel } from "@/components/chart/chart-theme";

export function ScanView() {
  return (
    <RequireLogin>
      <Scan />
    </RequireLogin>
  );
}

function Scan() {
  const params = useSearchParams();
  const strategies = useQuery({ queryKey: ["strategies"], queryFn: endpoints.strategies, staleTime: Infinity });
  const options = useQuery({ queryKey: ["backtest-options"], queryFn: endpoints.backtestOptions, staleTime: Infinity });
  const failed = strategies.error ?? options.error;
  if (failed) return <p className="mt-20 text-center text-sm text-red-400">{(failed as Error).message}</p>;
  if (!strategies.data?.length || !options.data) return <Spinner />;
  const o = options.data;
  const fallback: ScanSettings = {
    symbol: "RELIANCE",
    timeframes: ["1D", "15m"],
    period: "5Y",
    start: "",
    end: "",
    capital: o.capital,
    broker: o.default_broker,
    slippage: o.slippage_pct,
    slab: "30",
  };
  const initial = settingsFrom(new URLSearchParams(params.toString()), fallback);
  return <ScanLab key={params.toString()} strategies={strategies.data} options={o} initial={initial} autoRun={params.get("run") === "1"} />;
}

type Failure = { timeframe: Timeframe; message: string };

const isNum = (s: string) => s.trim() !== "" && Number.isFinite(Number(s));

function problemWith(s: ScanSettings): string | null {
  if (!s.symbol.trim()) return "Pick a stock.";
  if (!s.timeframes.length) return "Pick at least one timeframe.";
  if (!isNum(s.capital) || Number(s.capital) <= 0) return "Capital must be a positive amount.";
  if (!isNum(s.slippage) || Number(s.slippage) < 0 || Number(s.slippage) > 2) return "Slippage must be 0-2%.";
  if (!isNum(s.slab) || Number(s.slab) < 0 || Number(s.slab) > 50) return "Tax slab must be 0-50%.";
  if (s.period === "custom" && s.start && s.end && s.start > s.end) return "Start date must be before the end date.";
  return null;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function ScanLab({ strategies, options, initial, autoRun }: { strategies: Strategy[]; options: BacktestOptions; initial: ScanSettings; autoRun: boolean }) {
  // the last scan in this browser, when it was run with the same settings
  const [saved] = useState(() => {
    const s = loadScan();
    return s && sameSettings(s.settings, initial) ? s : null;
  });
  const [settings, setSettings] = useState<ScanSettings>(initial);
  const [ran, setRan] = useState<ScanSettings | null>(saved?.settings ?? null); // settings of the results on screen
  const [results, setResults] = useState<ScanResult[]>(saved?.results ?? []);
  const [benches, setBenches] = useState<Bench[]>(saved?.benches ?? []);
  const [failures, setFailures] = useState<Failure[]>(saved?.failed ?? []);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [sort, setSort] = useState<SortKey>("return");
  const [desc, setDesc] = useState(true);
  const stop = useRef(false);
  const running = progress !== null && progress.done < progress.total;
  const set = (patch: Partial<ScanSettings>) => setSettings({ ...settings, ...patch });
  const batches = useMemo(() => planBatches(strategies, settings.timeframes), [strategies, settings.timeframes]);
  const runs = batches.reduce((n, b) => n + b.ids.length, 0);

  async function start(s: ScanSettings) {
    const bad = problemWith(s);
    setError(bad);
    if (bad) return;
    const plan = planBatches(strategies, s.timeframes);
    stop.current = false;
    setRan(s);
    setResults([]);
    setBenches([]);
    setFailures([]);
    setProgress({ done: 0, total: plan.length });
    const all: ScanResult[] = [];
    const marks = new Map<Timeframe, Bench>();
    const fails: Failure[] = [];
    for (let i = 0; i < plan.length; i++) {
      const b = plan[i];
      if (stop.current) break;
      if (fails.some((f) => f.timeframe === b.timeframe)) {
        setProgress({ done: i + 1, total: plan.length });
        continue;
      }
      const req = {
        symbol: s.symbol.trim().toUpperCase(),
        timeframe: b.timeframe,
        strategy_ids: b.ids,
        period: s.period,
        ...(s.period === "custom" && s.start ? { start: `${s.start}T00:00:00` } : {}),
        ...(s.period === "custom" && s.end ? { end: `${s.end}T00:00:00` } : {}),
        capital: s.capital,
        broker: s.broker,
        slippage_pct: s.slippage,
        slab_pct: s.slab,
      };
      try {
        let resp;
        try {
          resp = await endpoints.scanBatch(req);
        } catch (e) {
          if (!(e instanceof ApiError) || e.status !== 429) throw e;
          await wait(5000); // Angel busy: one retry
          resp = await endpoints.scanBatch(req);
        }
        all.push(...toResults(resp, strategies));
        if (!marks.has(b.timeframe)) marks.set(b.timeframe, benchOf(resp));
        setResults([...all]);
        setBenches([...marks.values()]);
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) {
          fails.push({ timeframe: b.timeframe, message: e.message });
          setFailures([...fails]);
        } else {
          setError((e as Error).message);
          stop.current = true;
        }
      }
      setProgress({ done: i + 1, total: plan.length });
    }
    setProgress((p) => (p ? { ...p, done: p.total } : p));
    saveScan({ settings: s, results: all, benches: [...marks.values()], failed: fails, at: Date.now() });
  }

  useEffect(() => {
    if (saved || !autoRun) return;
    const id = setTimeout(() => void start(initial), 0);
    return () => clearTimeout(id);
    // runs once on open
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function onSort(k: SortKey) {
    if (k === sort) setDesc(!desc);
    else {
      setSort(k);
      setDesc(k !== "max_dd" && k !== "name"); // smaller drawdown first
    }
  }

  const bhBy = buyHoldBy(benches);
  const shown = sortRows(applyFilters(results, filters, bhBy), sort, desc);
  const swingBenches = benches.filter((b) => sectionOf(b.timeframe) === "swing");
  const intradayBenches = benches.filter((b) => sectionOf(b.timeframe) === "intraday");
  const swingBench = filters.timeframe === "1W" ? (bhBy["1W"] ?? null) : (bhBy["1D"] ?? bhBy["1W"] ?? null);
  const swing = shown.filter((r) => sectionOf(r.timeframe) === "swing");
  const intraday = shown.filter((r) => sectionOf(r.timeframe) === "intraday");
  const ranTfs = ran?.timeframes ?? [];
  const hasSwing = ranTfs.some((t) => sectionOf(t) === "swing");
  const hasIntraday = ranTfs.some((t) => sectionOf(t) === "intraday");
  const hidden = results.length - shown.length;

  function toggleTf(t: Timeframe) {
    const has = settings.timeframes.includes(t);
    set({ timeframes: has ? settings.timeframes.filter((x) => x !== t) : SCAN_TIMEFRAMES.filter((x) => x === t || settings.timeframes.includes(x)) });
  }

  return (
    <Page>
      <div className="mb-4">
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          Strategy scan <Info term="scan" label="Strategy scan" />
        </h1>
        <p className="text-sm text-zinc-500">Every built-in strategy on one stock, ranked. Same capital, broker and slippage for all.</p>
      </div>

      <Card>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void start(settings);
          }}
        >
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <div className="col-span-2 md:col-span-1">
              <Label text="Stock" term="stock">
                <SymbolField value={settings.symbol} onChange={(symbol) => set({ symbol })} />
              </Label>
            </div>
            <div className="col-span-2 md:col-span-1">
              <Label text="Timeframes" term="scanTimeframes">
                <div role="group" aria-label="Timeframes" className="flex flex-wrap gap-1">
                  {SCAN_TIMEFRAMES.map((t) => (
                    <button
                      key={t}
                      type="button"
                      aria-pressed={settings.timeframes.includes(t)}
                      onClick={() => toggleTf(t)}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium ${settings.timeframes.includes(t) ? "bg-emerald-600 on-accent" : "bg-zinc-900 text-zinc-300 hover:bg-zinc-800"}`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </Label>
            </div>
            <div className="col-span-2">
              <Label text="Period" term="period">
                <Segmented
                  label="Period"
                  value={settings.period}
                  onChange={(period: Period) => set({ period })}
                  options={options.periods.map((p) => ({ value: p, label: PERIOD_LABEL[p] }))}
                />
              </Label>
            </div>
            {settings.period === "custom" && (
              <>
                <Label text="From">
                  <TextInput type="date" aria-label="From date" value={settings.start} onChange={(e) => set({ start: e.target.value })} />
                </Label>
                <Label text="To">
                  <TextInput type="date" aria-label="To date" value={settings.end} onChange={(e) => set({ end: e.target.value })} />
                </Label>
              </>
            )}
            <Label text="Capital (₹)" term="capital">
              <TextInput inputMode="decimal" aria-label="Capital" value={settings.capital} onChange={(e) => set({ capital: e.target.value })} />
            </Label>
            <Label text="Broker charges" term="broker">
              <Select label="Broker" value={settings.broker} onChange={(broker) => set({ broker })} options={options.brokers.map((b) => ({ value: b.id, label: b.name }))} />
            </Label>
            <Label text="Slippage %" term="slippage">
              <TextInput inputMode="decimal" aria-label="Slippage" value={settings.slippage} onChange={(e) => set({ slippage: e.target.value })} />
            </Label>
            <Label text="Tax slab % (intraday)" term="slab">
              <TextInput inputMode="decimal" aria-label="Tax slab" value={settings.slab} onChange={(e) => set({ slab: e.target.value })} />
            </Label>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            {running ? (
              <button
                type="button"
                onClick={() => {
                  stop.current = true;
                }}
                className="rounded-lg border border-zinc-700 px-6 py-2.5 font-medium hover:bg-zinc-900 sm:w-56"
              >
                ■ Stop
              </button>
            ) : (
              <button type="submit" className="rounded-lg bg-emerald-600 px-6 py-2.5 font-medium on-accent hover:bg-emerald-500 sm:w-56">
                ▶ Scan {runs} runs
              </button>
            )}
            <span className="text-xs text-zinc-500">Sent in groups of 10; results fill in as each group finishes.</span>
            {error && (
              <p role="alert" className="text-sm text-red-400">
                {error}
              </p>
            )}
          </div>
          {progress && running && (
            <div role="progressbar" aria-label="Scan progress" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done} className="h-1.5 overflow-hidden rounded-full bg-zinc-800">
              <div className="h-full bg-emerald-500 transition-all" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
            </div>
          )}
        </form>
      </Card>

      {ran && (
        <div className="mt-6 space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="text-xl font-semibold">
                Results · <span className="text-emerald-400">{ran.symbol}</span>
              </h2>
              <p className="text-xs text-zinc-500">
                {PERIOD_LABEL[ran.period]} · {shown.length} of {results.length} shown{hidden > 0 ? ` (${hidden} hidden by filters)` : ""}
                {running && progress ? ` · scanning group ${progress.done}/${progress.total}…` : ""}
              </p>
            </div>
          </div>

          <ScanOverview rows={shown} buyHold={bhBy} settings={ran} />

          <Card>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h3 className="flex items-center gap-2 text-sm font-semibold">
                Filters
                {activeFilters(filters) > 0 && <span className="rounded-full bg-emerald-500/15 px-2 py-px text-[11px] font-semibold text-emerald-400">{activeFilters(filters)} on</span>}
              </h3>
              <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                <span className="flex items-center gap-1.5">
                  Sort
                  <Select
                    label="Sort by"
                    value={sort}
                    onChange={(k: SortKey) => {
                      setSort(k);
                      setDesc(k !== "max_dd" && k !== "name");
                    }}
                    options={SORTS}
                  />
                </span>
                <button type="button" onClick={() => setDesc(!desc)} aria-label={desc ? "Highest first" : "Lowest first"} className="rounded-md border border-zinc-800 px-2 py-1.5 hover:bg-zinc-900">
                  {desc ? "↓" : "↑"}
                </button>
                <Info term="testReturn" label="Train / test" />
              </div>
            </div>
            <ScanFilters f={filters} onChange={setFilters} timeframes={ranTfs} />
            {failures.map((f) => (
              <p key={f.timeframe} className="mt-3 text-xs text-amber-400">
                ⚠ {f.timeframe}: {f.message}
              </p>
            ))}
          </Card>

          {hasSwing && (
            <Section title="Swing" sub="Delivery (CNC) · long only · held overnight" benches={swingBenches} settings={ran} filter={filters.timeframe}>
              <BenchPanel benches={swingBenches.filter((b) => filters.timeframe === "all" || b.timeframe === filters.timeframe)} rows={swing} />
              <ScanTable rows={swing} settings={ran} sort={sort} desc={desc} onSort={onSort} label="Swing strategies" benchmark={swingBench} />
            </Section>
          )}
          {hasIntraday && (
            <Section title="Intraday" sub="MIS · long and short · closed by 15:15" benches={intradayBenches} settings={ran} filter={filters.timeframe}>
              <ScanTable rows={intraday} settings={ran} sort={sort} desc={desc} onSort={onSort} label="Intraday strategies" benchmark={null} />
            </Section>
          )}
          <p className="text-xs text-zinc-500">Past results on one stock are not a promise. Results are kept in this browser only.</p>
        </div>
      )}
    </Page>
  );
}

const SORTS: { value: SortKey; label: string }[] = [
  { value: "return", label: "Return" },
  { value: "train", label: "Train (first 70%)" },
  { value: "test", label: "Test (last 30%)" },
  { value: "cagr", label: "CAGR" },
  { value: "after_tax", label: "After tax" },
  { value: "win_rate", label: "Win rate" },
  { value: "profit_factor", label: "Profit factor" },
  { value: "max_dd", label: "Max drawdown" },
  { value: "trades", label: "Trades" },
  { value: "name", label: "Name" },
];

/** Dates each timeframe's data covers; amber when shorter than the chosen period. */
function Coverage({ b, settings }: { b: Bench; settings: ScanSettings }) {
  const c = coverage(b, settings.period);
  return (
    <span
      title={c.short ? `Stored data is shorter than ${PERIOD_LABEL[settings.period]}` : undefined}
      className={`inline-flex flex-wrap items-center gap-x-1.5 rounded-full border px-2.5 py-1 text-[11px] tabular-nums ${
        c.short ? "border-amber-500/40 bg-amber-500/10 text-amber-300" : "border-zinc-800 bg-zinc-900/60 text-zinc-400"
      }`}
    >
      <span className="font-semibold text-zinc-200">{b.timeframe}</span>
      <span>
        {istLabel(b.start_t, false)} → {istLabel(b.end_t, false)}
      </span>
      <span className="text-zinc-500">·</span>
      <span>{c.years < 1 ? `${Math.round(c.years * 12)} months` : `${c.years.toFixed(1)} yrs`}</span>
      <span className="text-zinc-500">·</span>
      <span>{b.bars.toLocaleString("en-IN")} candles</span>
      {c.short && c.wanted !== null && <span>⚠ only this much stored (asked {c.wanted}Y)</span>}
    </span>
  );
}

function Section({
  title,
  sub,
  benches,
  settings,
  filter,
  children,
}: {
  title: string;
  sub: string;
  benches: Bench[];
  settings: ScanSettings;
  filter: Timeframe | "all";
  children: React.ReactNode;
}) {
  const shownBenches = benches.filter((b) => filter === "all" || b.timeframe === filter);
  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{title}</h2>
          <p className="text-xs text-zinc-500">{sub}</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {shownBenches.map((b) => (
            <Coverage key={b.timeframe} b={b} settings={settings} />
          ))}
        </div>
      </div>
      {children}
    </Card>
  );
}
