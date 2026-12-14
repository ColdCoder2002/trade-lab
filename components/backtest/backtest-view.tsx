"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { endpoints } from "@/lib/api";
import { CATEGORY_LABEL, formFromRequest, fromParams, initialForm, toRequest, validate, withStrategy, withSuggestedRisk, type FormState } from "@/lib/backtest/form";
import { saveLast, unusedSuggestions } from "@/lib/backtest/report";
import { scanHref } from "@/lib/backtest/scan";
import { labelsOf, type Labels } from "@/lib/backtest/rules";
import type { BacktestOptions, BacktestResult, IndicatorSpec, RunDetail, Strategy } from "@/lib/backtest/types";
import { Card, Page, RequireLogin, Spinner } from "@/components/auth/require-login";
import { EquityChart } from "@/components/backtest/equity-chart";
import { MonthlyHeatmap } from "@/components/backtest/monthly-heatmap";
import { Info } from "@/components/backtest/info";
import { ChargesPanel, HoldingSummary, Notes, SummaryCards, TrainTest } from "@/components/backtest/report";
import { RunActions } from "@/components/backtest/run-actions";
import { SetupPanel } from "@/components/backtest/setup-panel";
import { StrategyDetails, StrategySheet } from "@/components/backtest/strategy-sheet";
import { TaxPanel } from "@/components/backtest/tax-panel";
import { TradeTable } from "@/components/backtest/trade-table";
import { TradesChart } from "@/components/backtest/trades-chart";
import { istLabel } from "@/components/chart/chart-theme";

export function BacktestView() {
  return (
    <RequireLogin>
      <Backtest />
    </RequireLogin>
  );
}

const TABS = ["Trades on chart", "Trade list", "Equity", "Monthly", "Charges", "Tax", "Train / test"] as const;
type Tab = (typeof TABS)[number];

function Backtest() {
  const params = useSearchParams();
  const strategies = useQuery({ queryKey: ["strategies"], queryFn: endpoints.strategies, staleTime: Infinity });
  const options = useQuery({ queryKey: ["backtest-options"], queryFn: endpoints.backtestOptions, staleTime: Infinity });
  const indicators = useQuery({ queryKey: ["indicators"], queryFn: endpoints.indicators, staleTime: Infinity });
  const openId = Number(params.get("open")) || null; // a saved / recent run from /backtest/runs
  const opened = useQuery({ queryKey: ["run", openId], queryFn: () => endpoints.run(openId!), enabled: openId !== null });

  const failed = strategies.error ?? options.error ?? indicators.error ?? opened.error;
  if (failed) return <p className="mt-20 text-center text-sm text-red-400">{(failed as Error).message}</p>;
  if (!strategies.data?.length || !options.data || !indicators.data || (openId !== null && !opened.data)) return <Spinner />;
  if (opened.data) {
    const d = opened.data;
    const strategy = strategies.data.find((s) => s.id === d.strategy_id) ?? d.result.strategy;
    const list = strategies.data.some((s) => s.id === strategy.id) ? strategies.data : [...strategies.data, strategy];
    return (
      <Lab
        key={`open-${d.id}`}
        strategies={list}
        options={options.data}
        specs={indicators.data}
        initial={formFromRequest(d.request, strategy, options.data)}
        autoRun={false}
        loaded={d}
      />
    );
  }
  const wanted = strategies.data.find((s) => s.id === params.get("strategy")) ?? strategies.data[0];
  const symbol = params.get("symbol")?.toUpperCase() || "RELIANCE";
  const initial = fromParams(initialForm(wanted, options.data, symbol), wanted, new URLSearchParams(params.toString()));
  // key: a new stock or strategy in the URL (e.g. "Backtest it" from a stock page) starts a fresh form
  return <Lab key={params.toString()} strategies={strategies.data} options={options.data} specs={indicators.data} initial={initial} autoRun={params.get("run") === "1"} />;
}

function StrategyButton({ s, onOpen, labels }: { s: Strategy | undefined; onOpen: () => void; labels: Labels }) {
  const [show, setShow] = useState(false);
  return (
    <div className="min-w-0">
      <div className="mb-1 flex items-center gap-1.5 text-xs text-zinc-400">
        Strategy <Info term="strategy" label="Strategy" />
      </div>
      <button
        type="button"
        onClick={onOpen}
        aria-label="Choose strategy"
        className="flex w-full min-w-0 items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-900/60 px-3 py-2 text-left hover:border-emerald-600"
      >
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium">{s?.name ?? "Pick a strategy"}</span>
          {s && (
            <span className="block truncate text-[11px] text-zinc-500">
              {CATEGORY_LABEL[s.category]} · {s.side === "short" ? "Short · " : ""}
              {s.timeframes.join(" ")} · {s.description}
            </span>
          )}
        </span>
        <span className="shrink-0 text-xs text-emerald-400">Change ▾</span>
      </button>
      {s && (
        <>
          <button type="button" onClick={() => setShow(!show)} className="tap mt-1 text-xs text-sky-400 hover:underline" aria-expanded={show}>
            {show ? "Hide how it works" : "Show how it works"}
          </button>
          {show && <StrategyDetails s={s} labels={labels} />}
        </>
      )}
    </div>
  );
}

function Lab({
  strategies,
  options,
  specs,
  initial,
  autoRun,
  loaded = null,
}: {
  strategies: Strategy[];
  options: BacktestOptions;
  specs: IndicatorSpec[];
  initial: FormState;
  autoRun: boolean;
  loaded?: RunDetail | null;
}) {
  const labels = useMemo(() => labelsOf(specs), [specs]);
  const [form, setForm] = useState<FormState>(initial);
  const [picking, setPicking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("Trades on chart");
  const [selected, setSelected] = useState<number | null>(null);
  const results = useRef<HTMLDivElement>(null);
  const tabs = useRef<HTMLDivElement>(null);
  const run = useMutation({
    mutationFn: endpoints.runBacktest,
    onSuccess: (r) => {
      saveLast(r);
      setSelected(null);
    },
  });
  const strategy = strategies.find((s) => s.id === form.strategyId);

  useEffect(() => {
    if (run.data && window.innerWidth < 1024) results.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [run.data]);

  const autoRan = useRef(false);
  useEffect(() => {
    if (!autoRun || autoRan.current) return;
    autoRan.current = true;
    submit();
    // runs once when opened from a scan row
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function submit() {
    const bad = !strategy ? "Pick a strategy." : validate(form);
    setProblem(bad);
    if (!bad) run.mutate(toRequest(form));
  }

  function runWithSuggested() {
    const next = withSuggestedRisk(form);
    setForm(next);
    const bad = validate(next);
    setProblem(bad);
    if (!bad) run.mutate(toRequest(next));
  }

  function showOnChart(i: number) {
    setSelected(i);
    setTab("Trades on chart");
    tabs.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const result: BacktestResult | undefined = run.data ?? loaded?.result;
  const suggests = result ? unusedSuggestions(result) : null;

  return (
    <Page>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold">Backtest</h1>
          <p className="text-sm text-zinc-500">Test a strategy on past prices with real charges, stops and trailing stops.</p>
        </div>
        <span className="flex gap-2">
          <a
            href={`/backtest/patterns?symbol=${encodeURIComponent(form.symbol.trim().toUpperCase() || "RELIANCE")}`}
            className="rounded-lg border border-violet-500/40 bg-gradient-to-r from-violet-500/15 to-amber-500/10 px-3 py-1.5 text-sm text-violet-100 hover:from-violet-500/25"
          >
            🕯 Pattern Lab
          </a>
          <a href="/backtest/runs" className="rounded-lg border border-zinc-700 px-3 py-1.5 text-sm hover:bg-zinc-900">
            ★ Saved runs
          </a>
        </span>
      </div>

      <Card>
        <SetupPanel
          form={form}
          setForm={setForm}
          strategy={strategy}
          strategyPicker={<StrategyButton s={strategy} labels={labels} onOpen={() => setPicking(true)} />}
          options={options}
          busy={run.isPending}
          error={problem ?? (run.error ? (run.error as Error).message : null)}
          onRun={submit}
          scanLink={scanHref({
            symbol: form.symbol.trim().toUpperCase() || "RELIANCE",
            timeframes: ["1D", "15m"],
            period: form.period,
            start: form.start,
            end: form.end,
            capital: form.capital,
            broker: form.broker,
            slippage: form.slippage,
            slab: form.slab,
          })}
        />
      </Card>

      <div ref={results} className="mt-4 scroll-mt-20 space-y-4">
        {!result && !run.isPending && (
          <p className="rounded-2xl border border-dashed border-zinc-800 py-10 text-center text-sm text-zinc-500">Results appear here after you run a backtest.</p>
        )}
        {run.isPending && !result && <Spinner />}
        <AnimatePresence mode="wait">
          {result && (
            <motion.div
              key={`${result.run_id ?? ""}-${result.symbol}-${result.strategy.id}-${result.summary.final_equity}`}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: run.isPending ? 0.5 : 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="space-y-4"
            >
              <Card>
                <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-lg font-semibold">
                    {result.strategy.name} · {result.symbol}
                  </h2>
                  <span className="text-xs text-zinc-500">
                    {result.timeframe} · {result.product} · {istLabel(result.start_t, false)} → {istLabel(result.end_t, false)} · {result.bars} candles
                  </span>
                </div>
                <div className="mb-3">
                  <RunActions key={result.run_id ?? "new"} r={result} item={!run.data && loaded ? loaded : null} />
                </div>
                <SummaryCards r={result} />
                <div className="mt-3 space-y-3">
                  {suggests && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-800/40 bg-sky-500/5 px-3 py-2 text-xs text-zinc-300">
                      <span>
                        This strategy suggests <span className="font-medium text-sky-300">{suggests}</span>. Not used in this run (pure buy / sell rules).
                      </span>
                      {form.strategyId === result.strategy.id && (
                        <button type="button" onClick={runWithSuggested} disabled={run.isPending} className="rounded-md border border-sky-700/60 px-2.5 py-1 text-sky-300 hover:bg-sky-500/10 disabled:opacity-50">
                          Run again with them
                        </button>
                      )}
                    </div>
                  )}
                  <HoldingSummary r={result} />
                  <Notes r={result} />
                </div>
              </Card>
              <Card>
                <div ref={tabs} className="mb-3 flex scroll-mt-20 flex-wrap items-center justify-between gap-2">
                  <div role="tablist" aria-label="Report" className="flex gap-1 overflow-x-auto">
                    {TABS.filter((t) => t !== "Train / test" || result.train).map((t) => (
                      <button
                        key={t}
                        role="tab"
                        aria-selected={tab === t}
                        onClick={() => setTab(t)}
                        className={`shrink-0 rounded-md px-3 py-1 text-sm ${tab === t ? "bg-zinc-800 text-zinc-100" : "text-zinc-400 hover:bg-zinc-900"}`}
                      >
                        {t}
                        {t === "Trade list" && ` (${result.trades.length})`}
                      </button>
                    ))}
                  </div>
                  {tab === "Trades on chart" && (
                    <a href="/backtest/chart" target="_blank" rel="noopener" className="rounded-md border border-zinc-700 px-3 py-1 text-xs hover:bg-zinc-900">
                      Open chart in new tab ↗
                    </a>
                  )}
                </div>
                {tab === "Trades on chart" && (
                  <>
                    <TradesChart r={result} selected={selected} onSelect={setSelected} />
                    {selected !== null && result.trades[selected] && (
                      <p className="mt-2 text-xs text-zinc-400">
                        Trade #{selected + 1} selected ·{" "}
                        <button type="button" className="text-sky-400 hover:underline" onClick={() => setTab("Trade list")}>
                          see why it bought and sold
                        </button>
                      </p>
                    )}
                  </>
                )}
                {tab === "Trade list" && <TradeTable r={result} onChart={showOnChart} />}
                {tab === "Equity" && <EquityChart r={result} />}
                {tab === "Monthly" && <MonthlyHeatmap r={result} />}
                {tab === "Charges" && <ChargesPanel r={result} />}
                {tab === "Tax" && <TaxPanel r={result} />}
                {tab === "Train / test" && <TrainTest r={result} />}
              </Card>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {picking && (
        <StrategySheet
          strategies={strategies}
          selected={form.strategyId}
          labels={labels}
          onPick={(s) => {
            setForm(withStrategy(form, s, options));
            setPicking(false);
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </Page>
  );
}
