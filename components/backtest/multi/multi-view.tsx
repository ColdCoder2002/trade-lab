"use client";

import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { useMemo, useRef, useState } from "react";

import { ApiError, endpoints } from "@/lib/api";
import { CATEGORY_LABEL, PERIOD_LABEL } from "@/lib/backtest/form";
import { affordability, capitalPerStock, combineEqual, curveStats, MULTI_BATCH, periodStart, replayShared, stockStats, type Mode, type Point } from "@/lib/backtest/multi";
import { labelsOf } from "@/lib/backtest/rules";
import type { BacktestOptions, IndicatorSpec, MultiStock, Period, Strategy } from "@/lib/backtest/types";
import { money } from "@/lib/format";
import { Card, Page, RequireLogin, Spinner } from "@/components/auth/require-login";
import { Check, Label, Segmented, Select, TextInput } from "@/components/backtest/fields";
import { Info } from "@/components/backtest/info";
import { EquityCompare } from "@/components/backtest/multi/equity-compare";
import { StockTable } from "@/components/backtest/multi/stock-table";
import { Meter, pct, tone } from "@/components/backtest/scan/ui";
import { BrokerPicker } from "@/components/backtest/setup-panel";
import { StrategySheet } from "@/components/backtest/strategy-sheet";

export function MultiView() {
  return (
    <RequireLogin>
      <Multi />
    </RequireLogin>
  );
}

function Multi() {
  const params = useSearchParams();
  const strategies = useQuery({ queryKey: ["strategies"], queryFn: endpoints.strategies, staleTime: Infinity });
  const options = useQuery({ queryKey: ["backtest-options"], queryFn: endpoints.backtestOptions, staleTime: Infinity });
  const indicators = useQuery({ queryKey: ["indicators"], queryFn: endpoints.indicators, staleTime: Infinity });
  const indices = useQuery({ queryKey: ["indices"], queryFn: endpoints.indices, staleTime: Infinity });
  const lists = useQuery({ queryKey: ["watchlists"], queryFn: endpoints.watchlists });
  const failed = strategies.error ?? options.error ?? indicators.error ?? indices.error;
  if (failed) return <p className="mt-20 text-center text-sm text-red-400">{(failed as Error).message}</p>;
  if (!strategies.data?.length || !options.data || !indicators.data || !indices.data) return <Spinner />;
  const daily = strategies.data.filter((s) => s.timeframes.includes("1D") || s.timeframes.includes("1W"));
  const wanted = daily.find((s) => s.id === params.get("strategy")) ?? daily[0];
  const universes: Universe[] = [
    ...indices.data.map((i) => ({ id: `index:${i.symbol}`, label: `${i.name} (${i.members})`, group: i.kind === "broad" ? "Indices" : "Sectors" })),
    ...(lists.data ?? []).filter((w) => w.symbols.length).map((w) => ({ id: `list:${w.id}`, label: `${w.name} (${w.symbols.length})`, group: "Watchlists" })),
  ];
  return (
    <Lab
      strategies={daily}
      options={options.data}
      specs={indicators.data}
      universes={universes}
      watchlists={lists.data ?? []}
      initial={{
        strategyId: wanted.id,
        universe: universes.some((u) => u.id === `index:${params.get("universe")}`) ? `index:${params.get("universe")}` : "index:NIFTY50",
        timeframe: "1D",
        period: (["1Y", "3Y", "5Y", "10Y", "15Y", "max"] as Period[]).find((p) => p === params.get("period")) ?? "5Y",
        capital: params.get("capital") ?? "1000000",
        broker: params.get("broker") ?? options.data.default_broker,
        slippage: params.get("slippage") ?? options.data.slippage_pct,
        slab: params.get("slab") ?? "30",
        mode: "equal",
        slots: "10",
        ownRisk: false,
      }}
    />
  );
}

type Universe = { id: string; label: string; group: string };
type Setup = {
  strategyId: string;
  universe: string;
  timeframe: "1D" | "1W";
  period: Period;
  capital: string;
  broker: string;
  slippage: string;
  slab: string;
  mode: Mode;
  slots: string;
  ownRisk: boolean;
};
type ListInfo = { dated: boolean; as_of: string | null; recorded_since: string | null } | null; // null: a watchlist
type Result = { setup: Setup; perStock: number; stocks: MultiStock[]; skipped: { symbol: string; reason: string }[]; nifty: Point[]; requested: number; list: ListInfo };

const isNum = (s: string) => s.trim() !== "" && Number.isFinite(Number(s));

function Lab({
  strategies,
  options,
  specs,
  universes,
  watchlists,
  initial,
}: {
  strategies: Strategy[];
  options: BacktestOptions;
  specs: IndicatorSpec[];
  universes: Universe[];
  watchlists: { id: number; symbols: string[] }[];
  initial: Setup;
}) {
  const labels = useMemo(() => labelsOf(specs), [specs]);
  const [s, setS] = useState<Setup>(initial);
  const [picking, setPicking] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const stop = useRef(false);
  const set = (p: Partial<Setup>) => setS({ ...s, ...p });
  const strategy = strategies.find((x) => x.id === s.strategyId) ?? strategies[0];
  const running = progress !== null && progress.done < progress.total;
  const groups = [...new Set(universes.map((u) => u.group))];

  /** Watchlist symbols, or the index list in force when the period starts (when one was recorded). */
  async function symbolsOf(u: string): Promise<{ symbols: string[]; list: ListInfo }> {
    if (u.startsWith("list:")) return { symbols: watchlists.find((w) => `list:${w.id}` === u)?.symbols ?? [], list: null };
    const m = await endpoints.membersAt(u.slice("index:".length), periodStart(s.period) ?? new Date().toISOString().slice(0, 10));
    return { symbols: m.symbols, list: { dated: m.dated, as_of: m.as_of, recorded_since: m.recorded_since } };
  }

  async function run() {
    const bad = !isNum(s.capital) || Number(s.capital) <= 0 ? "Capital must be a positive amount." : s.mode === "shared" && (!Number.isInteger(Number(s.slots)) || Number(s.slots) < 1 || Number(s.slots) > 100) ? "Max open positions must be 1-100." : null;
    setError(bad);
    if (bad) return;
    stop.current = false;
    setResult(null);
    try {
      const { symbols, list } = await symbolsOf(s.universe);
      if (!symbols.length) throw new Error("This list has no stocks.");
      const perStock = capitalPerStock(Number(s.capital), s.mode, symbols.length, Number(s.slots));
      const batches: string[][] = [];
      for (let i = 0; i < symbols.length; i += MULTI_BATCH) batches.push(symbols.slice(i, i + MULTI_BATCH));
      setProgress({ done: 0, total: batches.length });
      const acc: Result = { setup: s, perStock, stocks: [], skipped: [], nifty: [], requested: symbols.length, list };
      for (let i = 0; i < batches.length && !stop.current; i++) {
        const req = {
          strategy_id: s.strategyId,
          symbols: batches[i],
          timeframe: s.timeframe,
          period: s.period,
          capital_per_stock: String(perStock),
          broker: s.broker,
          slippage_pct: s.slippage,
          slab_pct: s.slab,
          use_strategy_risk: s.ownRisk,
        };
        let resp;
        try {
          resp = await endpoints.multiBatch(req);
        } catch (e) {
          if (!(e instanceof ApiError) || e.status !== 429) throw e;
          await new Promise((r) => setTimeout(r, 5000));
          resp = await endpoints.multiBatch(req);
        }
        acc.stocks.push(...resp.stocks);
        acc.skipped.push(...resp.skipped);
        if (!acc.nifty.length) acc.nifty = resp.nifty.map(([t, v]) => ({ t, v }));
        setResult({ ...acc, stocks: [...acc.stocks], skipped: [...acc.skipped] });
        setProgress({ done: i + 1, total: batches.length });
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setProgress((p) => (p ? { ...p, done: p.total } : p));
    }
  }

  return (
    <Page>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            Many stocks <Info term="multi" label="Many stocks" />
          </h1>
          <p className="text-sm text-zinc-500">One strategy on a whole index, sector or watchlist, as one portfolio.</p>
        </div>
        <a href="/backtest" className="rounded-lg border border-zinc-700 px-3 py-1.5 text-sm hover:bg-zinc-900">
          ← One stock
        </a>
      </div>

      <Card>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void run();
          }}
        >
          <div>
            <div className="mb-1 text-xs text-zinc-400">Strategy</div>
            <button type="button" onClick={() => setPicking(true)} aria-label="Choose strategy" className="flex w-full min-w-0 items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-900/60 px-3 py-2 text-left hover:border-emerald-600">
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{strategy.name}</span>
                <span className="block truncate text-[11px] text-zinc-500">
                  {CATEGORY_LABEL[strategy.category]} · {strategy.description}
                </span>
              </span>
              <span className="shrink-0 text-xs text-emerald-400">Change ▾</span>
            </button>
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <div className="col-span-2">
              <Label text="Stocks" term="universe">
                <select aria-label="Stocks" value={s.universe} onChange={(e) => set({ universe: e.target.value })} className="w-full rounded-lg border border-zinc-800 bg-zinc-900/60 px-2.5 py-1.5 text-sm text-zinc-100 outline-none focus:border-emerald-500">
                  {groups.map((g) => (
                    <optgroup key={g} label={g}>
                      {universes
                        .filter((u) => u.group === g)
                        .map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.label}
                          </option>
                        ))}
                    </optgroup>
                  ))}
                </select>
              </Label>
            </div>
            <Label text="Timeframe" term="timeframe">
              <Segmented label="Timeframe" value={s.timeframe} onChange={(timeframe) => set({ timeframe })} options={(["1D", "1W"] as const).map((t) => ({ value: t, label: t, disabled: !strategy.timeframes.includes(t) }))} />
            </Label>
            <Label text="Period" term="period">
              <Select label="Period" value={s.period} onChange={(period: Period) => set({ period })} options={(["1Y", "3Y", "5Y", "10Y", "15Y", "max"] as Period[]).map((p) => ({ value: p, label: PERIOD_LABEL[p] }))} />
            </Label>
            <Label text="Total capital (₹)" term="capital">
              <TextInput inputMode="decimal" aria-label="Capital" value={s.capital} onChange={(e) => set({ capital: e.target.value })} />
            </Label>
            <Label text="Broker charges" term="broker">
              <BrokerPicker value={s.broker} onChange={(broker) => set({ broker })} options={options} />
            </Label>
            <Label text="Slippage %" term="slippage">
              <TextInput inputMode="decimal" aria-label="Slippage" value={s.slippage} onChange={(e) => set({ slippage: e.target.value })} />
            </Label>
            <Label text="Tax slab %" term="slab">
              <TextInput inputMode="decimal" aria-label="Tax slab" value={s.slab} onChange={(e) => set({ slab: e.target.value })} />
            </Label>
          </div>
          <div className="grid gap-3 rounded-xl border border-zinc-800 p-3 md:grid-cols-[1fr_auto] md:items-end">
            <Label text="Portfolio" term="multiMode">
              <Segmented
                label="Portfolio"
                value={s.mode}
                onChange={(mode: Mode) => set({ mode })}
                options={[
                  { value: "equal", label: "Equal capital per stock" },
                  { value: "shared", label: "Shared capital, max N open" },
                ]}
              />
            </Label>
            {s.mode === "shared" && (
              <Label text="Max open positions">
                <TextInput inputMode="numeric" aria-label="Max open positions" value={s.slots} onChange={(e) => set({ slots: e.target.value })} className="md:w-32" />
              </Label>
            )}
            <div className="md:col-span-2">
              <Check checked={s.ownRisk} onChange={(ownRisk) => set({ ownRisk })}>
                Use the strategy&apos;s own stop-loss / target / trailing (off = pure buy / sell rules)
              </Check>
            </div>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            {running ? (
              <button type="button" onClick={() => (stop.current = true)} className="rounded-lg border border-zinc-700 px-6 py-2.5 font-medium hover:bg-zinc-900 sm:w-56">
                ■ Stop
              </button>
            ) : (
              <button type="submit" className="rounded-lg bg-emerald-600 px-6 py-2.5 font-medium on-accent hover:bg-emerald-500 sm:w-56">
                ▶ Run on all stocks
              </button>
            )}
            <span className="text-xs text-zinc-500">Uses stored data only; sent {MULTI_BATCH} stocks at a time.</span>
            {error && (
              <p role="alert" className="text-sm text-red-400">
                {error}
              </p>
            )}
          </div>
          {progress && running && (
            <div role="progressbar" aria-label="Run progress" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done} className="h-1.5 overflow-hidden rounded-full bg-zinc-800">
              <div className="h-full bg-emerald-500 transition-all" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
            </div>
          )}
        </form>
      </Card>

      {result && result.stocks.length > 0 && <Results r={result} strategy={strategy} universe={universes.find((u) => u.id === result.setup.universe)} running={running} />}
      {result && !result.stocks.length && !running && (
        <p className="mt-4 rounded-2xl border border-dashed border-zinc-800 py-10 text-center text-sm text-zinc-500">No stock in this list has stored data for this timeframe yet.</p>
      )}

      {picking && (
        <StrategySheet
          strategies={strategies}
          selected={s.strategyId}
          labels={labels}
          onPick={(x) => {
            set({ strategyId: x.id, timeframe: x.timeframes.includes(s.timeframe) ? s.timeframe : "1D" });
            setPicking(false);
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </Page>
  );
}

function Note({ tone: t, children }: { tone: "amber" | "sky" | "emerald"; children: React.ReactNode }) {
  const cls = { amber: "border-amber-500/30 bg-amber-500/5 text-amber-300", sky: "border-sky-500/30 bg-sky-500/5 text-sky-300", emerald: "border-emerald-500/30 bg-emerald-500/5 text-emerald-300" }[t];
  return <div className={`rounded-xl border px-3 py-2 text-xs leading-relaxed ${cls}`}>{children}</div>;
}

const lakh = (v: number) => `₹${money(v).replace(".00", "")}`;

/** What could make this run look better or worse than it really was. */
function Warnings({ r }: { r: Result }) {
  const { setup, list } = r;
  const afford = affordability(r.stocks, r.perStock, setup.mode, Number(setup.slots));
  const split = r.stocks.filter((s) => s.splits.length);
  return (
    <div className="space-y-2">
      {list?.dated ? (
        <Note tone="emerald">✓ Uses the index list as published on {list.as_of}, so stocks that later left the index are included.</Note>
      ) : (
        <Note tone="amber">
          ⚠ Uses today&apos;s stock list: stocks that left the index or were delisted in past years are missing, so older results look better than they were (survivorship bias). Old lists are not
          available for free.{" "}
          {list
            ? list.recorded_since
              ? `A dated copy of the list is kept every month since ${list.recorded_since}; runs that start after that date use the list of that time.`
              : "From the next monthly update a dated copy of the list is kept, so later runs can use the list of their start date."
            : "Watchlists are always today's list."}
        </Note>
      )}
      {(afford.never.length > 0 || afford.partly.length > 0) && (
        <Note tone="amber">
          ⚠ Each stock gets {lakh(r.perStock)}, and shares can only be bought whole.{" "}
          {afford.never.length > 0 && (
            <>
              {afford.never.length} stock{afford.never.length === 1 ? "" : "s"} ({afford.never.slice(0, 6).join(", ")}
              {afford.never.length > 6 ? "…" : ""}) never cost less than that, so they could not trade at all.{" "}
            </>
          )}
          {afford.partly.length > 0 && (
            <>
              {afford.partly.length} more cost more than that at times, so some of their trades were skipped.{" "}
            </>
          )}
          Use at least <span className="font-semibold">{lakh(afford.suggested)}</span> total capital for a fair test.
        </Note>
      )}
      {split.length > 0 && (
        <Note tone="amber">
          ⚠ Possible unadjusted split or bonus in {split.map((s) => s.symbol).join(", ")}: a price jump that matches a split ratio. Their results may be wrong; check the stock&apos;s chart.
        </Note>
      )}
      <Note tone="sky">
        Prices are adjusted for splits and bonuses (checked on all stored stocks). Dividends are not added to the strategy, to buy & hold or to the Nifty 50 (a price index), so the comparison is like
        for like; real returns would be about 1-1.5% a year higher with dividends.
        {setup.mode === "shared" && " Shared capital is replayed from each stock's trades: value moves when trades close, so the drawdown is on closed trades."}
      </Note>
    </div>
  );
}

function Tile({ label, value, sub, className = "" }: { label: string; value: string; sub?: React.ReactNode; className?: string }) {
  return (
    <div className="min-w-0 rounded-2xl border border-zinc-800/80 bg-zinc-950/60 p-3 sm:p-4">
      <div className="truncate text-[11px] uppercase tracking-wide text-zinc-500">{label}</div>
      <div className={`mt-1 truncate text-xl font-semibold tabular-nums ${className}`}>{value}</div>
      {sub && <div className="mt-0.5 truncate text-[11px] text-zinc-500">{sub}</div>}
    </div>
  );
}

function Results({ r, strategy, universe, running }: { r: Result; strategy: Strategy; universe?: Universe; running: boolean }) {
  const { setup } = r;
  const slots = Number(setup.slots);
  const shared = setup.mode === "shared" ? replayShared(r.stocks, slots) : null;
  const curve = shared ? shared.curve : combineEqual(r.stocks);
  const stats = curveStats(curve);
  const st = stockStats(r.stocks);
  const start = curve[0]?.t ?? 0;
  const nifty = r.nifty.filter((p) => p.t >= start);
  const niftyPct = nifty.length > 1 ? (nifty[nifty.length - 1].v / nifty[0].v - 1) * 100 : null;
  // equal capital: only the stocks that ran hold money (left-out stocks had no data)
  const capital = setup.mode === "equal" ? r.perStock * r.stocks.length : Number(setup.capital);
  const trades = shared ? shared.taken.length : st.trades;
  const wins = shared ? shared.taken.filter((t) => Number(t.pnl_pct) > 0).length : st.wins;
  const reportHref = (s: MultiStock) => {
    const p = new URLSearchParams({ strategy: strategy.id, symbol: s.symbol, timeframe: setup.timeframe, period: setup.period, capital: String(r.perStock), broker: setup.broker, slippage: setup.slippage, slab: setup.slab, train: "1", run: "1" });
    return `/backtest?${p.toString()}`;
  };

  return (
    <div className="mt-6 space-y-4">
      <div>
        <h2 className="text-xl font-semibold">
          Results · <span className="text-emerald-400">{universe?.label ?? "stocks"}</span>
        </h2>
        <p className="text-xs text-zinc-500">
          {strategy.name} · {setup.timeframe} · {PERIOD_LABEL[setup.period]} · {r.stocks.length} of {r.requested} stocks{running ? " · running…" : ""} ·{" "}
          {setup.mode === "equal" ? `₹${money(r.perStock).replace(".00", "")} per stock` : `${slots} slots of ₹${money(r.perStock).replace(".00", "")}`}
        </p>
      </div>

      <Warnings r={r} />

      <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        <Tile label="Portfolio return" value={pct(stats.returnPct)} className={tone(stats.returnPct)} sub={`₹${money(capital * (1 + stats.returnPct / 100)).replace(".00", "")} from ₹${money(capital).replace(".00", "")}`} />
        <Tile label="CAGR" value={pct(stats.cagrPct)} className={tone(stats.cagrPct)} sub={`${stats.years.toFixed(1)} years`} />
        <Tile label="Max drawdown" value={stats.maxDrawdownPct > 0.005 ? `−${money(stats.maxDrawdownPct)}%` : "0.00%"} className={stats.maxDrawdownPct > 0.005 ? "text-red-400" : ""} sub={setup.mode === "shared" ? "on closed trades" : "weekly"} />
        <Tile
          label="Nifty 50 (same weeks)"
          value={niftyPct === null ? "—" : pct(niftyPct)}
          className={niftyPct === null ? "" : tone(niftyPct)}
          sub={niftyPct === null ? "index history too short" : <span className={tone(stats.returnPct - niftyPct)}>{pct(stats.returnPct - niftyPct)} vs Nifty</span>}
        />
        <Tile label="Trades" value={String(trades)} sub={shared ? `${shared.missed} missed (all slots full)` : `across ${r.stocks.length} stock${r.stocks.length === 1 ? "" : "s"}`} />
        <Tile label="Win rate" value={trades ? `${money((wins / trades) * 100)}%` : "—"} />
        <div className="min-w-0 rounded-2xl border border-zinc-800/80 bg-zinc-950/60 p-3 sm:p-4">
          <div className="text-[11px] uppercase tracking-wide text-zinc-500">Stocks profitable</div>
          <div className="mt-1 text-xl font-semibold tabular-nums">
            {st.profitable} <span className="text-sm font-normal text-zinc-500">/ {r.stocks.length}</span>
          </div>
          <div className="mt-2">
            <Meter value={st.profitable} max={r.stocks.length} />
          </div>
        </div>
        <div className="min-w-0 rounded-2xl border border-zinc-800/80 bg-zinc-950/60 p-3 sm:p-4">
          <div className="text-[11px] uppercase tracking-wide text-zinc-500">Beat their buy & hold</div>
          <div className="mt-1 text-xl font-semibold tabular-nums">
            {st.beatBuyHold} <span className="text-sm font-normal text-zinc-500">/ {st.withBuyHold}</span>
          </div>
          <div className="mt-2">
            <Meter value={st.beatBuyHold} max={st.withBuyHold} className="bg-sky-500" />
          </div>
        </div>
      </div>

      <Card>
        <h3 className="mb-2 text-sm font-semibold">Portfolio vs Nifty 50</h3>
        <EquityCompare portfolio={curve} nifty={r.nifty} />
      </Card>

      <Card>
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold">Each stock on its own</h3>
          <span className="text-[11px] text-zinc-500">Median return {pct(st.medianReturn)} · tap a stock for its full report</span>
        </div>
        <StockTable stocks={r.stocks} reportHref={reportHref} />
      </Card>

      {r.skipped.length > 0 && (
        <details className="rounded-xl border border-zinc-800 px-3 py-2 text-xs text-zinc-400">
          <summary className="cursor-pointer">
            {r.skipped.length} stock{r.skipped.length === 1 ? "" : "s"} left out{setup.mode === "equal" ? " (their share is not invested)" : ""}
          </summary>
          <ul className="mt-2 grid gap-1 sm:grid-cols-2">
            {r.skipped.map((x) => (
              <li key={x.symbol}>
                <span className="font-medium text-zinc-300">{x.symbol}</span> · {x.reason}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
