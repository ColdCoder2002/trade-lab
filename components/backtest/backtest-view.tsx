"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useSearchParams } from "next/navigation";
import { useState } from "react";

import { endpoints } from "@/lib/api";
import { initialForm, toRequest, validate, type FormState } from "@/lib/backtest/form";
import type { BacktestOptions, BacktestResult, Strategy } from "@/lib/backtest/types";
import { Card, Page, RequireLogin, Spinner } from "@/components/auth/require-login";
import { EquityChart } from "@/components/backtest/equity-chart";
import { ChargesTable, Notes, SummaryCards, TrainTest } from "@/components/backtest/report";
import { SetupForm } from "@/components/backtest/setup-form";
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

const TABS = ["Equity", "Trades on chart", "Trade list", "Charges"] as const;
type Tab = (typeof TABS)[number];

function Backtest() {
  const params = useSearchParams();
  const strategies = useQuery({ queryKey: ["strategies"], queryFn: endpoints.strategies, staleTime: Infinity });
  const options = useQuery({ queryKey: ["backtest-options"], queryFn: endpoints.backtestOptions, staleTime: Infinity });

  if (strategies.error || options.error)
    return <p className="mt-20 text-center text-sm text-red-400">{((strategies.error ?? options.error) as Error).message}</p>;
  if (!strategies.data?.length || !options.data) return <Spinner />;
  const wanted = strategies.data.find((s) => s.id === params.get("strategy")) ?? strategies.data[0];
  const symbol = params.get("symbol")?.toUpperCase() || "RELIANCE";
  return <Lab strategies={strategies.data} options={options.data} initial={initialForm(wanted, options.data, symbol)} />;
}

function Lab({ strategies, options, initial }: { strategies: Strategy[]; options: BacktestOptions; initial: FormState }) {
  const [form, setForm] = useState<FormState>(initial);
  const [problem, setProblem] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("Equity");
  const run = useMutation({ mutationFn: endpoints.runBacktest });

  const submit = () => {
    const bad = validate(form);
    setProblem(bad);
    if (!bad) run.mutate(toRequest(form));
  };
  const result: BacktestResult | undefined = run.data;

  return (
    <Page>
      <h1 className="mb-1 text-2xl font-semibold">Backtest</h1>
      <p className="mb-5 text-sm text-zinc-500">
        Test any strategy on past data: next-candle fills, Angel One charges, stop-loss, target and trailing stops.
      </p>
      <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
        <Card className="h-fit lg:sticky lg:top-20">
          <SetupForm
            form={form}
            setForm={setForm}
            strategies={strategies}
            options={options}
            busy={run.isPending}
            error={problem ?? (run.error ? (run.error as Error).message : null)}
            onRun={submit}
          />
        </Card>
        <div className="min-w-0 space-y-4">
          {!result && !run.isPending && (
            <Card>
              <p className="py-16 text-center text-sm text-zinc-500">Pick a strategy and a stock, then run the backtest.</p>
            </Card>
          )}
          {run.isPending && !result && <Spinner />}
          <AnimatePresence mode="wait">
            {result && (
              <motion.div
                key={`${result.symbol}-${result.strategy.id}-${result.summary.final_equity}`}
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
                      {result.timeframe} · {result.product} · {istLabel(result.start_t, false)} → {istLabel(result.end_t, false)} ·{" "}
                      {result.bars} candles
                    </span>
                  </div>
                  <SummaryCards r={result} />
                  <div className="mt-3 space-y-3">
                    <Notes r={result} />
                    <TrainTest r={result} />
                  </div>
                </Card>
                <Card>
                  <div role="tablist" aria-label="Report" className="mb-3 flex flex-wrap gap-1">
                    {TABS.map((t) => (
                      <button
                        key={t}
                        role="tab"
                        aria-selected={tab === t}
                        onClick={() => setTab(t)}
                        className={`rounded-md px-3 py-1 text-sm ${tab === t ? "bg-zinc-800 text-zinc-100" : "text-zinc-400 hover:bg-zinc-900"}`}
                      >
                        {t}
                        {t === "Trade list" && ` (${result.trades.length})`}
                      </button>
                    ))}
                  </div>
                  {tab === "Equity" && <EquityChart r={result} />}
                  {tab === "Trades on chart" && <TradesChart r={result} />}
                  {tab === "Trade list" && <TradeTable r={result} />}
                  {tab === "Charges" && <ChargesTable c={result.summary.charges} />}
                </Card>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </Page>
  );
}
