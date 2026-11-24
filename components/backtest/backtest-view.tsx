"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { endpoints } from "@/lib/api";
import { CATEGORY_LABEL, initialForm, toRequest, validate, withStrategy, type FormState } from "@/lib/backtest/form";
import { loadCustom, saveCustom, upsert } from "@/lib/backtest/custom-store";
import { emptyDraft, labelsOf, strategyToDraft, type Draft, type Labels } from "@/lib/backtest/rules";
import type { BacktestOptions, BacktestResult, IndicatorSpec, Strategy } from "@/lib/backtest/types";
import { Card, Page, RequireLogin, Spinner } from "@/components/auth/require-login";
import { Builder } from "@/components/backtest/builder";
import { EquityChart } from "@/components/backtest/equity-chart";
import { Segmented, Select } from "@/components/backtest/fields";
import { Info } from "@/components/backtest/info";
import { ChargesTable, Notes, SummaryCards, TrainTest } from "@/components/backtest/report";
import { SetupPanel } from "@/components/backtest/setup-panel";
import { StrategyDetails, StrategySheet } from "@/components/backtest/strategy-sheet";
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
type Mode = "default" | "custom";

function Backtest() {
  const params = useSearchParams();
  const strategies = useQuery({ queryKey: ["strategies"], queryFn: endpoints.strategies, staleTime: Infinity });
  const options = useQuery({ queryKey: ["backtest-options"], queryFn: endpoints.backtestOptions, staleTime: Infinity });
  const indicators = useQuery({ queryKey: ["indicators"], queryFn: endpoints.indicators, staleTime: Infinity });

  const failed = strategies.error ?? options.error ?? indicators.error;
  if (failed) return <p className="mt-20 text-center text-sm text-red-400">{(failed as Error).message}</p>;
  if (!strategies.data?.length || !options.data || !indicators.data) return <Spinner />;
  const wanted = strategies.data.find((s) => s.id === params.get("strategy")) ?? strategies.data[0];
  const symbol = params.get("symbol")?.toUpperCase() || "RELIANCE";
  return (
    <Lab
      defaults={strategies.data}
      options={options.data}
      specs={indicators.data}
      initial={initialForm(wanted, options.data, symbol)}
    />
  );
}

function StrategyButton({ s, onOpen, labels }: { s: Strategy | undefined; onOpen: () => void; labels: Labels }) {
  const [show, setShow] = useState(false);
  return (
    <div className="min-w-0">
      <div className="flex items-stretch gap-2">
        <button
          type="button"
          onClick={onOpen}
          aria-label="Choose strategy"
          className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-900/60 px-3 py-2 text-left hover:border-emerald-600"
        >
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium">{s?.name ?? "Pick a strategy"}</span>
            {s && (
              <span className="block truncate text-[11px] text-zinc-500">
                {CATEGORY_LABEL[s.category]} · {s.side === "short" ? "Short · " : ""}
                {s.timeframes.join(" ")}
              </span>
            )}
          </span>
          <span className="shrink-0 text-xs text-emerald-400">Change ▾</span>
        </button>
      </div>
      {s && (
        <>
          <button type="button" onClick={() => setShow(!show)} className="mt-1 text-xs text-sky-400 hover:underline" aria-expanded={show}>
            {show ? "Hide how it works" : "Show how it works"}
          </button>
          {show && <StrategyDetails s={s} labels={labels} />}
        </>
      )}
    </div>
  );
}

function Lab({
  defaults,
  options,
  specs,
  initial,
}: {
  defaults: Strategy[];
  options: BacktestOptions;
  specs: IndicatorSpec[];
  initial: FormState;
}) {
  const labels = useMemo(() => labelsOf(specs), [specs]);
  const [mode, setMode] = useState<Mode>("default");
  const [custom, setCustom] = useState<Strategy[]>(() => loadCustom());
  const [form, setForm] = useState<FormState>(initial);
  const [lastDefault, setLastDefault] = useState(initial.strategyId);
  const [picking, setPicking] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("Equity");
  const [showCustomRules, setShowCustomRules] = useState(false);
  const results = useRef<HTMLDivElement>(null);
  const run = useMutation({ mutationFn: endpoints.runBacktest });

  const list = mode === "default" ? defaults : custom;
  const strategy = list.find((s) => s.id === form.strategyId);

  useEffect(() => {
    if (run.data && window.innerWidth < 1024) results.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [run.data]);

  function choose(s: Strategy) {
    setForm(withStrategy(form, s, options));
    if (mode === "default") setLastDefault(s.id);
    setPicking(false);
    setNotice(null);
  }

  function switchMode(next: Mode) {
    setMode(next);
    setNotice(null);
    if (next === "default") {
      choose(defaults.find((s) => s.id === lastDefault) ?? defaults[0]);
    } else if (custom.length) {
      setForm(withStrategy(form, custom[0], options));
    } else {
      setDraft(emptyDraft());
    }
  }

  function customize(s: Strategy) {
    const d = strategyToDraft(s, true);
    setPicking(false);
    if (!d) {
      setNotice(`"${s.name}" mixes AND and OR groups; the builder edits one group per side, so start from a simpler one.`);
      return;
    }
    setDraft(d);
  }

  function saveDraft(saved: Strategy) {
    let s = saved;
    if (!draft?.id) {
      // a new strategy never replaces an existing one with the same name
      let n = 2;
      while (custom.some((x) => x.id === s.id)) s = { ...saved, id: `${saved.id}-${n++}` };
    }
    const next = upsert(custom, s);
    setCustom(next);
    if (!saveCustom(next)) setNotice("Could not save in this browser (storage blocked); it works until you reload.");
    setMode("custom");
    setForm(withStrategy(form, s, options));
    setDraft(null);
  }

  function removeCustom() {
    if (!strategy || !window.confirm(`Delete "${strategy.name}"?`)) return;
    const next = custom.filter((s) => s.id !== strategy.id);
    setCustom(next);
    saveCustom(next);
    if (next.length) setForm(withStrategy(form, next[0], options));
  }

  function submit() {
    const bad = !strategy ? "Pick a strategy." : validate(form);
    setProblem(bad);
    if (bad || !strategy) return;
    const req = toRequest(form);
    run.mutate(mode === "custom" ? { ...req, strategy_id: undefined, strategy } : req);
  }

  const picker =
    mode === "default" ? (
      <div>
        <div className="mb-1 flex items-center gap-1.5 text-xs text-zinc-400">
          Strategy <Info term="strategy" label="Strategy" />
        </div>
        <StrategyButton s={strategy} labels={labels} onOpen={() => setPicking(true)} />
      </div>
    ) : (
      <div>
        <div className="mb-1 flex items-center gap-1.5 text-xs text-zinc-400">
          My strategy <Info term="strategy" label="Strategy" />
        </div>
        {custom.length ? (
          <div className="flex flex-wrap items-center gap-2">
            <div className="min-w-0 flex-1">
              <Select
                label="My strategy"
                value={form.strategyId}
                options={custom.map((s) => ({ value: s.id, label: s.name }))}
                onChange={(id) => choose(custom.find((s) => s.id === id)!)}
              />
            </div>
            <button type="button" onClick={() => strategy && setDraft(strategyToDraft(strategy, false))} className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs hover:bg-zinc-900">
              Edit
            </button>
            <button type="button" onClick={removeCustom} className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-red-300 hover:bg-zinc-900">
              Delete
            </button>
            <button type="button" onClick={() => setDraft(emptyDraft())} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium on-accent">
              + New
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => setDraft(emptyDraft())} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium on-accent">
            + Build your first strategy
          </button>
        )}
        {strategy && (
          <>
            <button type="button" onClick={() => setShowCustomRules(!showCustomRules)} className="mt-1 text-xs text-sky-400 hover:underline">
              {showCustomRules ? "Hide rules" : "Show rules"}
            </button>
            {showCustomRules && <StrategyDetails s={strategy} labels={labels} />}
          </>
        )}
      </div>
    );

  const result: BacktestResult | undefined = run.data;

  return (
    <Page>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Backtest</h1>
          <p className="text-sm text-zinc-500">Test a strategy on past prices with real charges, stops and trailing stops.</p>
        </div>
        <div className="flex items-center gap-2">
          <Segmented
            label="Strategy type"
            value={mode}
            onChange={switchMode}
            options={[
              { value: "default", label: `Default (${defaults.length})` },
              { value: "custom", label: `Custom (${custom.length})` },
            ]}
          />
          <Info term="mode" label="Default or custom" />
        </div>
      </div>

      <Card>
        <SetupPanel
          form={form}
          setForm={setForm}
          strategy={strategy}
          strategyPicker={picker}
          options={options}
          busy={run.isPending}
          error={problem ?? (run.error ? (run.error as Error).message : null)}
          onRun={submit}
        />
        {notice && <p className="mt-2 text-xs text-amber-400">{notice}</p>}
      </Card>

      <div ref={results} className="mt-4 scroll-mt-20 space-y-4">
        {!result && !run.isPending && (
          <p className="rounded-2xl border border-dashed border-zinc-800 py-10 text-center text-sm text-zinc-500">
            Results appear here after you run a backtest.
          </p>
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
                    {result.timeframe} · {result.product} · {istLabel(result.start_t, false)} → {istLabel(result.end_t, false)} · {result.bars}{" "}
                    candles
                  </span>
                </div>
                <SummaryCards r={result} />
                <div className="mt-3 space-y-3">
                  <Notes r={result} />
                  <TrainTest r={result} />
                </div>
              </Card>
              <Card>
                <div role="tablist" aria-label="Report" className="mb-3 flex gap-1 overflow-x-auto">
                  {TABS.map((t) => (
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
                {tab === "Equity" && <EquityChart r={result} />}
                {tab === "Trades on chart" && <TradesChart r={result} />}
                {tab === "Trade list" && <TradeTable r={result} />}
                {tab === "Charges" && <ChargesTable c={result.summary.charges} />}
              </Card>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {picking && (
        <StrategySheet
          strategies={defaults}
          selected={form.strategyId}
          labels={labels}
          onPick={choose}
          onCustomize={customize}
          onClose={() => setPicking(false)}
        />
      )}
      {draft && <Builder initial={draft} specs={specs} onSave={saveDraft} onClose={() => setDraft(null)} />}
    </Page>
  );
}
