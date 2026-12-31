"use client";

import Link from "next/link";
import { useMemo } from "react";

import { Pnl, Seg } from "@/components/fno/calls/bits";
import { WinBar } from "@/components/fno/calls/summary";
import { SwitchIcons } from "@/components/fno/strategies/switches";
import { type Filter, FILTERS, leaderboard, type SortKey, sorts, type StrategyCard, type StrategyType, testYears, type Tier, TIER_LABEL, TYPES } from "@/lib/fno/strategies";

export type View = { filter: Filter; type: StrategyType; sort: SortKey };

const TONE: Record<Tier, string> = {
  live: "text-f-up",
  pass: "text-f-up",
  near: "text-amber-500",
  few: "text-f-z",
  fail: "text-f-dn",
  untested: "text-f-z",
};

export function Result({ c, chip = false }: { c: StrategyCard; chip?: boolean }) {
  const t: Tier = c.tier ?? "untested";
  return <span className={`flex-none whitespace-nowrap text-xs font-semibold ${TONE[t]} ${chip ? "rounded-full border border-current px-2.5 py-px" : ""}`}>{TIER_LABEL[t]}</span>;
}

const winRate = (c: StrategyCard) => Math.round(Number(c.test?.win_rate ?? 0));

/** Filter, type and order; then the desktop table or the phone cards. */
export function StrategyList({ items, desktop, view, setView }: { items: StrategyCard[]; desktop: boolean; view: View; setView: (v: View) => void }) {
  const rows = useMemo(() => leaderboard(items, view.sort, view.filter, view.type), [items, view]);
  const years = useMemo(() => testYears(items), [items]);
  const firstLast = rows.find((r) => r.rank === null)?.c.key;
  const pick = `rounded-lg border border-f-ln bg-f-pn2 px-2.5 py-1.5 text-xs font-semibold text-f-tx ${desktop ? "" : "flex-1"}`;
  return (
    <>
      <div className={`mb-3 flex gap-2.5 ${desktop ? "flex-wrap items-center justify-between" : "flex-col"}`} data-testid="board-filters">
        <Seg label="Show" full={!desktop} value={view.filter} onChange={(filter) => setView({ ...view, filter })} options={FILTERS.map((f) => [f, f])} />
        <span className="flex gap-2">
          <select aria-label="Type" value={view.type} onChange={(e) => setView({ ...view, type: e.target.value as StrategyType })} className={pick}>
            {TYPES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <select aria-label="Sort by" value={view.sort} onChange={(e) => setView({ ...view, sort: e.target.value as SortKey })} className={pick}>
            {sorts(years).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </span>
      </div>
      <div data-testid="strategy-list" className={desktop ? "" : "grid gap-3"} style={{ "--years": years.length || 1 } as React.CSSProperties}>
        {rows.length === 0 && <p className="py-6 text-sm text-f-mu">No strategy here.</p>}
        {desktop && rows.length > 0 && <Head years={years} />}
        {rows.map(({ c, rank }) =>
          desktop ? (
            <div key={c.key}>
              {c.key === firstLast && <p className="border-t border-f-ln px-2.5 pb-1.5 pt-3.5 text-xs text-f-z">Under 40 trades, not ranked</p>}
              <TableRow c={c} rank={rank} years={years} />
            </div>
          ) : (
            <Card key={c.key} c={c} years={years} />
          ),
        )}
      </div>
    </>
  );
}

// One column a test year. Narrow windows drop Type first, then won and trades (all still on the
// strategy's page).
const COLS =
  "grid items-center gap-3.5 px-2.5 grid-cols-[24px_minmax(110px,1fr)_74px_repeat(var(--years),84px)_108px] " +
  "@min-[800px]:grid-cols-[24px_minmax(110px,1fr)_74px_36px_52px_repeat(var(--years),88px)_108px] " +
  "@min-[950px]:grid-cols-[24px_minmax(150px,1fr)_74px_104px_52px_repeat(var(--years),100px)_108px] " +
  "@min-[1100px]:grid-cols-[24px_minmax(170px,1.6fr)_80px_90px_104px_56px_repeat(var(--years),104px)_108px]";
const TYPE = "hidden @min-[1100px]:block";
const WON = "hidden @min-[800px]:block";

function Head({ years }: { years: string[] }) {
  return (
    <div className={`${COLS} sticky -top-3.5 z-20 border-b border-f-ln bg-f-pn py-2 text-xs text-f-z`} aria-hidden>
      <span />
      <span>Strategy</span>
      <span className={TYPE}>Type</span>
      <span>Result</span>
      <span className={WON}>Won</span>
      <span className={`${WON} text-right`}>Trades</span>
      {years.map((y) => (
        <span key={y} className="text-right">
          {y}
        </span>
      ))}
      <span className="text-right">Test, alert, buy</span>
    </div>
  );
}

const none = <span className="text-f-z">—</span>;
const amount = (v: string | undefined) => (v === undefined || Number(v) === 0 ? none : <Pnl v={Number(v)} />);

/** The name covers the whole row, so a click anywhere but the switches opens the strategy. */
function Name({ c }: { c: StrategyCard }) {
  return (
    <Link href={`/fno/strategies?s=${c.key}`} className="block truncate text-sm font-semibold after:absolute after:inset-0" title={c.name}>
      {c.name}
    </Link>
  );
}

function TableRow({ c, rank, years }: { c: StrategyCard; rank: number | null; years: string[] }) {
  const t = c.test;
  return (
    <div className={`${COLS} relative border-t border-f-ln py-2.5 text-[13px] tabular-nums hover:bg-f-pn2`} data-testid={`card-${c.key}`}>
      <span className="text-f-z">{rank ?? "–"}</span>
      <Name c={c} />
      <span className={`${TYPE} text-f-mu`}>{c.group}</span>
      <Result c={c} />
      <span className={WON}>
        {t && t.trades > 0 ? (
          <span className="flex items-center gap-2">
            <span className="w-[30px] flex-none text-right">{winRate(c)}%</span>
            <WinBar won={t.wins} lost={t.trades - t.wins} className="hidden h-[5px] w-[52px] @min-[950px]:flex" />
          </span>
        ) : (
          none
        )}
      </span>
      <span className={`${WON} text-right`}>{t ? t.trades : none}</span>
      {years.map((y) => (
        <b key={y} className="whitespace-nowrap text-right text-sm font-semibold" data-testid={`pnl-${y}`}>
          {amount(c.years[y]?.pnl)}
        </b>
      ))}
      <SwitchIcons c={c} />
    </div>
  );
}

/** Phone: one strategy as a card. */
function Card({ c, years }: { c: StrategyCard; years: string[] }) {
  const t = c.test;
  return (
    <article className="relative rounded-[14px] border border-f-ln bg-f-pn2 p-3.5 tabular-nums" data-testid={`card-${c.key}`}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="min-w-0">
          <Name c={c} />
        </h2>
        <Result c={c} />
      </div>
      <dl className="my-3 grid grid-cols-[repeat(var(--years),minmax(0,1fr))] gap-2">
        {years.map((y) => (
          <div key={y} data-testid={`pnl-${y}`}>
            <dt className="text-xs text-f-z">{y}</dt>
            <dd className="whitespace-nowrap text-[15px] font-bold leading-snug max-[350px]:text-[13px]">{amount(c.years[y]?.pnl)}</dd>
          </div>
        ))}
      </dl>
      <div className="flex items-center justify-between gap-3 border-t border-f-ln pt-2.5 text-xs text-f-mu">
        {t && t.trades > 0 ? `${winRate(c)}% won, ${t.trades} trades` : "No trades"}
        <SwitchIcons c={c} big />
      </div>
    </article>
  );
}
