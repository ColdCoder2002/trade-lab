"use client";

import Link from "next/link";
import { useState } from "react";

import { Pnl, rupees } from "@/components/fno/calls/bits";
import { Result } from "@/components/fno/strategies/list";
import { SwitchCards, SwitchError } from "@/components/fno/strategies/switches";
import { Trades } from "@/components/fno/strategies/trades";
import { type BtYear, checkNeed, checkValue, DAY_TYPES, PAIR_SIZE, type StrategyCard, TEST_SIZE, testYears } from "@/lib/fno/strategies";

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
  const trades = c.test && <Trades key={c.key} k={c.key} lastDay={c.last_day} pair={c.pair} desktop={desktop} />;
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
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(340px,1fr)_minmax(0,1.35fr)] grid-rows-1 gap-4" data-testid="strategy-page">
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

/** Each test year in its own column: never added up, the lots differ. */
function Figures({ c }: { c: StrategyCard }) {
  const years = testYears([c]);
  if (years.length === 0) return <p className="text-sm text-f-mu">No trades since 2025.</p>;
  const row = (name: string, show: (y: BtYear) => React.ReactNode): YearRow => [name, (y) => show(c.years[y]!)];
  return (
    <YearTable
      id="strategy-figures"
      corner="After charges"
      years={years}
      rows={[
        row("Profit", (y) => <Pnl v={Number(y.pnl)} />),
        row("Won", (y) => `${Math.round((y.wins * 100) / y.trades)}%`),
        row("Trades", (y) => y.trades),
        row("Avg money", (y) => rupees(Number(y.avg_used))),
        row("Avg profit", (y) => <Pnl v={Number(y.avg_win)} />),
        row("Avg loss", (y) => <Pnl v={Number(y.avg_loss)} />),
        row("Biggest fall", (y) => <Pnl v={-Number(y.worst_fall)} />),
      ]}
    />
  );
}

type YearRow = [name: string, show: (year: string) => React.ReactNode];

function YearTable({ id, corner = "", years, rows }: { id?: string; corner?: string; years: string[]; rows: YearRow[] }) {
  return (
    <table className="w-full text-right text-[13px] tabular-nums" data-testid={id}>
      <thead>
        <tr className="border-b border-f-ln text-f-z">
          <td className="py-2 text-left text-xs">{corner}</td>
          {years.map((y) => (
            <th key={y} scope="col" className="py-2 pl-2 text-sm font-semibold text-f-tx">
              {y}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map(([name, show]) => (
          <tr key={name} className="border-b border-f-ln last:border-0">
            <th scope="row" className="py-2 text-left font-normal text-f-mu">
              {name}
            </th>
            {years.map((y) => (
              <td key={y} className={`whitespace-nowrap py-2 pl-2 font-semibold ${name === "Profit" ? "text-[15px]" : ""}`}>
                {show(y)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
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
  const years = testYears([c]);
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
      {years.length > 0 && !c.pair && (
        <Fold id="by-day-type" name="By day type" sub="each year">
          <YearTable
            years={years}
            rows={DAY_TYPES.map(([key, label]) => [
              label,
              (y) => {
                const t = c.years[y]?.by_trend[key];
                if (!t) return <span className="text-f-z">—</span>;
                return (
                  <>
                    <Pnl v={Number(t.pnl)} />
                    <span className="block text-[11px] font-normal text-f-z">
                      {t.wins} of {t.trades} won
                    </span>
                  </>
                );
              },
            ])}
          />
        </Fold>
      )}
      <p className="border-t border-f-ln pt-3 text-xs text-f-z">
        {c.pair ? PAIR_SIZE : TEST_SIZE}
      </p>
    </div>
  );
}
