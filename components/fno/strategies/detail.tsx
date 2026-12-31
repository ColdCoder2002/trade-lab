"use client";

import Link from "next/link";
import { useState } from "react";

import { Pnl, rupees } from "@/components/fno/calls/bits";
import { WinBar } from "@/components/fno/calls/summary";
import { Result } from "@/components/fno/strategies/list";
import { SwitchCards, SwitchError } from "@/components/fno/strategies/switches";
import { Trades } from "@/components/fno/strategies/trades";
import { checkNeed, checkValue, DAY_TYPES, type StrategyCard } from "@/lib/fno/strategies";

/** One strategy on its own page: switches and figures, then every trade. */
export function StrategyPage({ c, desktop }: { c: StrategyCard | undefined; desktop: boolean }) {
  const back = (
    <Link href="/fno/strategies" className={`inline-block self-start text-sm font-semibold text-f-mu hover:text-f-tx ${desktop ? "pb-3" : "py-2.5"}`}>
      ‹ Strategies
    </Link>
  );
  if (!c)
    return (
      <>
        {back}
        <p className="mt-10 text-center text-sm text-f-mu">No such strategy.</p>
      </>
    );
  const top = (
    <>
      <div className="flex items-center gap-2.5">
        <h1 className="min-w-0 text-xl font-bold leading-tight">{c.name}</h1>
        <Result c={c} chip />
      </div>
      <p className="mt-1 text-[13px] text-f-mu">{c.idea}</p>
      <SwitchCards c={c} />
      <SwitchError />
      {c.test ? <Figures c={c} /> : <p className="text-sm text-f-mu">{c.status === "outdated" ? "The rule changed. Results come after the next backtest." : "Not tested yet."}</p>}
    </>
  );
  const trades = c.test && <Trades key={c.key} k={c.key} lastDay={c.last_day} desktop={desktop} />;
  if (!desktop)
    return (
      <section data-testid="strategy-page">
        {back}
        {top}
        <div className="mt-5 border-t border-f-ln pt-4">{trades}</div>
        <Rules c={c} />
      </section>
    );
  const box = "min-h-0 min-w-0 overflow-y-auto overscroll-contain rounded-xl border border-f-ln bg-f-pn p-[18px]";
  return (
    <>
      {back}
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(300px,1fr)_minmax(0,1.35fr)] grid-rows-1 gap-4" data-testid="strategy-page">
        <section className={box} data-testid="strategy-about">
          {top}
          <Rules c={c} />
        </section>
        <section className={box} data-testid="strategy-trades">
          {trades}
        </section>
      </div>
    </>
  );
}

function Figures({ c }: { c: StrategyCard }) {
  const t = c.test!;
  const m = c.money;
  const lost = t.trades - t.wins;
  const facts: [string, React.ReactNode][] = m
    ? [
        ["Avg money per trade", rupees(Number(m.avg_used))],
        ["Avg profit", <Pnl key="p" v={Number(m.avg_win)} />],
        ["Avg loss", <Pnl key="l" v={Number(m.avg_loss)} />],
        ["Biggest fall", <Pnl key="f" v={-Number(m.worst_fall)} />],
      ]
    : [];
  return (
    <div data-testid="strategy-figures">
      <p className="text-xs text-f-z">Since 2025 · after charges</p>
      <p className="text-[30px] font-bold leading-tight tracking-tight tabular-nums">
        <Pnl v={Number(t.pnl)} />
      </p>
      <p className="mb-1.5 mt-3 flex justify-between gap-2 text-xs font-semibold tabular-nums">
        <span className="text-f-up">{t.wins} won</span>
        <span className="font-medium text-f-z">{Math.round(Number(t.win_rate))}% win rate</span>
        <span className="text-f-dn">{lost} lost</span>
      </p>
      <WinBar won={t.wins} lost={lost} />
      {facts.length > 0 && (
        <dl className="mt-3.5 grid grid-cols-2 gap-x-5 gap-y-3 border-t border-f-ln pt-3.5">
          {facts.map(([k, v]) => (
            <div key={k}>
              <dt className="text-xs text-f-z">{k}</dt>
              <dd className="text-[15px] font-semibold tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

function Fold({ name, sub, id, children }: { name: string; sub: string; id: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-t border-f-ln" data-testid={id}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center justify-between gap-3 py-3 text-left">
        <b className="text-sm font-semibold">{name}</b>
        <span className="flex items-center gap-2 text-xs text-f-z">
          {sub}
          <span className={`text-[10px] transition-transform ${open ? "rotate-180" : ""}`} aria-hidden>
            ▼
          </span>
        </span>
      </button>
      {open && <div className="pb-3 text-[13px] tabular-nums">{children}</div>}
    </div>
  );
}

function Rules({ c }: { c: StrategyCard }) {
  if (!c.test) return null;
  return (
    <div className="mt-5">
      <Fold id="test-rules" name="Test rules" sub={`${c.checks.filter((k) => k.ok).length} of ${c.checks.length} met`}>
        {c.checks.map((k) => (
          <div key={k.label} className="grid grid-cols-[16px_minmax(0,1fr)_auto_112px] items-center gap-2 py-1">
            <span className={k.ok ? "text-f-up" : "text-f-dn"} aria-label={k.ok ? "met" : "not met"}>
              {k.ok ? "✓" : "✕"}
            </span>
            <span className="text-f-mu">{k.label}</span>
            <b className="font-semibold">{checkValue(k.value)}</b>
            <span className="text-right text-xs text-f-z">needs {checkNeed(k.need)}</span>
          </div>
        ))}
      </Fold>
      {c.by_trend && (
        <Fold id="by-day-type" name="By day type" sub="since 2025">
          {DAY_TYPES.map(([key, label]) => {
            const t = c.by_trend?.[key]?.test;
            return (
              <div key={key} className="grid grid-cols-[minmax(0,1fr)_auto_112px] items-center gap-2 py-1">
                <span className="text-f-mu">{label}</span>
                <b className="font-semibold">{t?.trades ? <Pnl v={Number(t.pnl)} /> : <span className="text-f-z">—</span>}</b>
                <span className="text-right text-xs text-f-z">{t?.trades ? `${t.trades} trades, ${Math.round(Number(t.win_rate))}% won` : "no trades"}</span>
              </div>
            );
          })}
        </Fold>
      )}
      <p className="border-t border-f-ln pt-3 text-xs text-f-z">
        Test size: 1% risk per trade{c.money ? `, about ${Number(c.money.avg_lots).toFixed(1)} lots` : ""}. Auto buy always takes 2 lots.
      </p>
    </div>
  );
}
