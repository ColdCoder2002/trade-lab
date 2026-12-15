"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion, type Variants } from "motion/react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useId, useMemo, useState } from "react";

import { RequireLogin } from "@/components/auth/require-login";
import { CountUp } from "@/components/common/count-up";
import { Switch } from "@/components/fno/book/shell";
import { ByDayType } from "@/components/fno/strategies/day-type";
import { BottomNav, PhoneTop } from "@/components/fno/phone/home";
import { useDesktop } from "@/hooks/use-desktop";
import { endpoints } from "@/lib/api";
import { rupees, shortRupees } from "@/lib/format";
import { clockLabel, dayLabel } from "@/lib/fno/sim";
import {
  checkValue,
  curvePath,
  EXIT_LABEL,
  fmtR,
  skipLabel,
  yearPnl,
  years,
  BOARD_FILTERS,
  inFilter,
  leaderboard,
  RANK_BY,
  TIER_LABEL,
  tierTone,
  type BoardFilter,
  type BtSummary,
  type RankKey,
  type StrategyCard,
  type Tier,
} from "@/lib/fno/strategies";

export function FnoStrategiesView() {
  return (
    <RequireLogin>
      <Strategies />
    </RequireLogin>
  );
}

const list: Variants = { show: { transition: { staggerChildren: 0.08 } } };
const item: Variants = {
  hidden: { opacity: 0, y: 14 },
  show: { opacity: 1, y: 0, transition: { duration: 0.35, ease: "easeOut" } },
};

/** How every strategy is tested, shown under the page title. */
const SETUP: [string, string][] = [
  ["Data", "Since 2021"],
  ["Option", "ATM"],
  ["Risk", "1% of ₹5L"],
  ["Costs", "Charges + slippage"],
  ["Train", "2021–24"],
  ["Test", "Since 2025"],
];

function Strategies() {
  const desktop = useDesktop();
  const pick = useSearchParams().get("s") ?? undefined; // ?s=<key>: that strategy (phone: its own page)
  const q = useQuery({ queryKey: ["fno-strategies"], queryFn: endpoints.fnoStrategies });
  if (q.error) return <p className="mt-20 text-center text-sm text-f-dn">{q.error.message}</p>;
  if (!q.data) return <p className="mt-20 text-center text-sm text-f-mu">Loading…</p>;
  const items = q.data.items;
  const owner = q.data.owner;
  if (!desktop)
    return (
      <div className="flex h-dvh flex-col overflow-hidden text-f-tx">
        <PhoneTop />
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-5">
          {pick ? <PhoneDetail c={items.find((x) => x.key === pick)} owner={owner} /> : <Page items={items} desktop={false} owner={owner} />}
        </div>
        <BottomNav active="Strategies" />
      </div>
    );
  return (
    <div className="flex h-[calc(100dvh-46px)] flex-col overflow-hidden px-5 pt-5 pb-4 text-f-tx">
      <Page items={items} desktop owner={owner} pick={pick} />
    </div>
  );
}

function Page({ items, desktop, owner, pick }: { items: StrategyCard[]; desktop: boolean; owner: boolean; pick?: string }) {
  return (
    <>
      <div className={desktop ? "flex items-end justify-between gap-6" : ""}>
        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
          className="min-w-0"
        >
          <h1 className="text-xl font-bold">Strategies</h1>
          <div className="mt-3 overflow-x-auto">
            <div className="flex w-max divide-x divide-f-ln overflow-hidden rounded-xl border border-f-ln bg-f-pn">
              {SETUP.map(([k, v], i) => (
                <motion.div
                  key={k}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.05 * i }}
                  className={desktop ? "px-4 py-2" : "px-3 py-1.5"}
                >
                  <p className="text-[10px] uppercase tracking-wide text-f-z">{k}</p>
                  <p
                    className={`whitespace-nowrap font-semibold ${desktop ? "text-[13px]" : "text-xs"} ${k === "Test" ? "text-f-am" : "text-f-tx"}`}
                  >
                    {v}
                  </p>
                </motion.div>
              ))}
            </div>
          </div>
        </motion.div>
        <Summary items={items} desktop={desktop} />
      </div>
      {desktop ? <Board items={items} owner={owner} pick={pick} /> : <PhoneList items={items} />}
    </>
  );
}

function Summary({ items, desktop }: { items: StrategyCard[]; desktop: boolean }) {
  const tested = items.filter((c) => c.test);
  const days = Math.max(0, ...items.map((c) => c.days));
  const trades = tested.reduce((n, c) => n + (c.train?.trades ?? 0) + (c.test?.trades ?? 0), 0);
  const best = Math.max(...tested.map((c) => Number(c.test?.avg_r ?? -99)), -99);
  return (
    <motion.div
      variants={list}
      initial="hidden"
      animate="show"
      className={desktop ? "grid w-[640px] flex-none grid-cols-4 gap-2" : "mt-4 flex gap-2 overflow-x-auto"}
      data-testid="strategies-summary"
    >
      <Tile desktop={desktop} label="Strategies" value={items.length} format={(n) => String(Math.round(n))} />
      <Tile desktop={desktop} label="Days tested" value={days} format={(n) => Math.round(n).toLocaleString("en-IN")} />
      <Tile desktop={desktop} label="Trades tested" value={trades} format={(n) => Math.round(n).toLocaleString("en-IN")} />
      <Tile
        desktop={desktop}
        label="Best test average"
        value={tested.length ? best : 0}
        format={(n) => (tested.length ? fmtR(n) : "—")}
        tone={best > 0 ? "up" : best < 0 && tested.length ? "dn" : undefined}
      />
    </motion.div>
  );
}

function Tile({
  desktop,
  label,
  value,
  format,
  tone,
}: {
  desktop: boolean;
  label: string;
  value: number;
  format: (n: number) => string;
  tone?: "up" | "dn";
}) {
  const color = tone === "up" ? "text-f-up" : tone === "dn" ? "text-f-dn" : "text-f-tx";
  return (
    <motion.div
      variants={item}
      className={`rounded-xl border border-f-ln bg-f-pn px-3 py-2.5 ${desktop ? "" : "w-[132px] flex-none"}`}
    >
      <p className="whitespace-nowrap text-[11px] uppercase tracking-wide text-f-z">{label}</p>
      <p className={`font-fmono text-2xl font-bold tabular-nums ${color}`}>
        <CountUp value={value} format={format} />
      </p>
    </motion.div>
  );
}

/** The gist of a strategy: its curve and the test years' average R and P&L. */
function Gist({ c, compact = false }: { c: StrategyCard; compact?: boolean }) {
  const t = c.test;
  if (!t)
    return <span className="text-xs text-f-z">{c.status === "outdated" ? "Rule changed" : "Not tested yet"}</span>;
  const avg = Number(t.avg_r);
  const pnl = Number(t.pnl);
  return (
    <>
      <Spark curve={c.curve} split={c.split} up={pnl > 0} small={compact} />
      <div className={`flex-none text-right ${compact ? "w-[84px]" : "w-[92px] sm:w-[110px]"}`}>
        <p className={`font-fmono text-base font-bold tabular-nums ${avg > 0 ? "text-f-up" : avg < 0 ? "text-f-dn" : ""}`}>
          {fmtR(avg)}
        </p>
        <p className={`font-fmono text-[11px] tabular-nums ${pnl > 0 ? "text-f-up" : pnl < 0 ? "text-f-dn" : "text-f-z"}`}>
          {rupees(t.pnl, true).replace(/\.\d\d$/, "")}
        </p>
        <p className="text-[10px] text-f-z">test since 2025</p>
      </div>
    </>
  );
}

const CHIP = { up: "border-f-up/45 text-f-up", am: "border-amber-500/45 text-amber-500", z: "border-f-ln2 text-f-z" } as const;

function TierChip({ c }: { c: StrategyCard }) {
  const t: Tier = c.tier ?? (c.test ? "fail" : "untested");
  return (
    <span className={`whitespace-nowrap rounded-full border px-2 py-px text-[10px] font-bold ${CHIP[tierTone(t)]} ${t === "few" ? "border-dashed" : ""}`}>
      {TIER_LABEL[t]}
    </span>
  );
}

/** Filter chips and "Rank by", shared by desktop and phone. */
function Controls({
  items,
  f,
  setF,
  k,
  setK,
}: {
  items: StrategyCard[];
  f: BoardFilter;
  setF: (f: BoardFilter) => void;
  k: RankKey;
  setK: (k: RankKey) => void;
}) {
  return (
    <div className="flex items-center gap-1.5 overflow-x-auto" data-testid="board-filters">
      {BOARD_FILTERS.map((x) => (
        <button
          key={x}
          type="button"
          onClick={() => setF(x)}
          aria-pressed={f === x}
          className={`flex-none whitespace-nowrap rounded-full border px-3 py-1 text-xs font-semibold ${f === x ? "border-f-tx bg-f-tx text-f-bg" : "border-f-ln text-f-mu hover:text-f-tx"}`}
        >
          {x} <span className="opacity-60">{items.filter((c) => inFilter(c, x)).length}</span>
        </button>
      ))}
      <label className="ml-auto flex flex-none items-center gap-2 whitespace-nowrap pl-2 text-xs text-f-z">
        Rank by
        <select
          value={k}
          onChange={(e) => setK(e.target.value as RankKey)}
          className="rounded-lg border border-f-ln bg-f-pn px-2 py-1 text-xs font-semibold text-f-tx"
          aria-label="Rank by"
        >
          {RANK_BY.map(([v, n]) => (
            <option key={v} value={v}>
              {n}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

function useBoard(items: StrategyCard[]) {
  const [f, setF] = useState<BoardFilter>("All");
  const [k, setK] = useState<RankKey>("avg");
  const rows = useMemo(() => leaderboard(items, k, f), [items, k, f]);
  return { f, setF, k, setK, rows };
}

const RANK_TONE = ["", "text-yellow-400", "text-zinc-300", "text-amber-600"];

function Rank({ n }: { n: number | null }) {
  return <span className={`font-fmono text-xs ${n !== null && n <= 3 ? RANK_TONE[n] : "text-f-z"}`}>{n ?? "–"}</span>;
}

function AvgBar({ v }: { v: number }) {
  const w = Math.min(Math.abs(v) / 0.6, 1) * 28;
  return (
    <span className="relative ml-2 inline-block h-1.5 w-14 overflow-hidden rounded-full bg-f-ln align-middle">
      <i className={`absolute inset-y-0 ${v >= 0 ? "bg-f-up" : "bg-f-dn"}`} style={{ left: v >= 0 ? 28 : 28 - w, width: w }} />
    </span>
  );
}

const rTone = (v: number) => (v > 0 ? "text-f-up" : v < 0 ? "text-f-dn" : "text-f-z");
const short = (v: string) => rupees(v, true).replace(/\.\d\d$/, "");

/** Desktop: the leaderboard on the left, the picked strategy in full on the right. */
function Board({ items, owner, pick }: { items: StrategyCard[]; owner: boolean; pick?: string }) {
  const b = useBoard(items);
  const [picked, setPicked] = useState(pick ?? b.rows[0]?.c.key ?? "");
  const c = items.find((x) => x.key === picked) ?? b.rows[0]?.c;
  const th = "sticky top-0 z-[1] whitespace-nowrap bg-f-pn2 px-2.5 py-2 text-[10px] font-semibold uppercase tracking-wide text-f-z";
  const firstUnranked = b.rows.find((r) => r.rank === null)?.c.key;
  return (
    <div className="mt-4 flex min-h-0 flex-1 flex-col gap-3">
      <Controls items={items} {...b} />
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(460px,560px)] grid-rows-1 gap-4">
        <div className="min-h-0 overflow-auto overscroll-contain rounded-xl border border-f-ln bg-f-pn" data-testid="strategy-list">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-right">
                <th className={`${th} text-left`}>#</th>
                <th className={`${th} text-left`}>Strategy</th>
                <th className={`${th} text-left`}>Status</th>
                <th className={th}>Test avg</th>
                <th className={th}>PF</th>
                <th className={th}>Win</th>
                <th className={th}>Trades</th>
                <th className={th}>Worst DD</th>
                <th className={th}>Test P&amp;L</th>
                <th className={th}>Train avg</th>
                <th className={`${th} text-left`}>Pass rule</th>
              </tr>
            </thead>
            <tbody>
              {b.rows.flatMap(({ c: x, rank }) => {
                const on = x.key === c?.key;
                const t = x.test;
                const head =
                  x.key === firstUnranked ? (
                    <tr key={`sep-${x.key}`}>
                      <td colSpan={11} className="border-t border-f-ln bg-f-bg px-2.5 py-1.5 text-[10px] uppercase tracking-wide text-f-z">
                        Under 40 test trades or not tested · not ranked
                      </td>
                    </tr>
                  ) : null;
                const td = `border-t border-f-ln px-2.5 py-2 ${on ? "bg-f-pn2" : ""}`;
                return [
                  head,
                  <tr
                    key={x.key}
                    onClick={() => setPicked(x.key)}
                    className="cursor-pointer whitespace-nowrap text-right hover:[&>td]:bg-f-pn2"
                    data-testid={`card-${x.key}`}
                  >
                    <td className={`${td} text-left ${on ? "shadow-[inset_3px_0_0_var(--f-tx)]" : ""}`}>
                      <Rank n={rank} />
                    </td>
                    <td className={`${td} max-w-[220px] text-left`}>
                      <button type="button" aria-pressed={on} onClick={() => setPicked(x.key)} className="block max-w-full truncate text-left font-semibold">
                        {x.name}
                      </button>
                      {x.group && <span className="text-[10px] text-f-z">{x.group}</span>}
                    </td>
                    <td className={`${td} text-left`}>
                      <TierChip c={x} />
                    </td>
                    {t ? (
                      <>
                        <td className={`${td} font-fmono font-bold tabular-nums ${rTone(Number(t.avg_r))}`}>
                          {fmtR(t.avg_r)}
                          <AvgBar v={Number(t.avg_r)} />
                        </td>
                        <td className={`${td} font-fmono tabular-nums`}>{t.profit_factor ?? "—"}</td>
                        <td className={`${td} font-fmono tabular-nums`}>{Math.round(Number(t.win_rate))}%</td>
                        <td className={`${td} font-fmono tabular-nums`}>{t.trades}</td>
                        <td className={`${td} font-fmono tabular-nums`}>{Number(t.max_dd_r).toFixed(1)}R</td>
                        <td className={`${td} font-fmono tabular-nums ${rTone(Number(t.pnl))}`}>{short(t.pnl)}</td>
                        <td className={`${td} font-fmono tabular-nums ${x.train ? rTone(Number(x.train.avg_r)) : ""}`}>{x.train ? fmtR(x.train.avg_r) : "—"}</td>
                        <td className={`${td} text-left font-fmono tracking-wider`}>
                          {x.checks.map((k) => (
                            <span key={k.label} title={k.label} className={k.ok ? "text-f-up" : "text-f-dn/75"}>
                              {k.ok ? "✓" : "✗"}
                            </span>
                          ))}
                        </td>
                      </>
                    ) : (
                      <td colSpan={8} className={`${td} text-left text-xs text-f-z`}>
                        {x.status === "outdated" ? "Rule changed" : "Not tested yet"}
                      </td>
                    )}
                  </tr>,
                ];
              })}
            </tbody>
          </table>
        </div>
        <AnimatePresence mode="wait">
          {c && (
            <motion.section
              key={c.key}
              initial={{ opacity: 0, x: 12 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -12 }}
              transition={{ duration: 0.22 }}
              className="min-h-0 min-w-0 overflow-y-auto overscroll-contain rounded-xl border border-f-ln bg-f-pn p-5"
              data-testid="strategy-detail"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <h2 className="text-lg font-bold">{c.name}</h2>
                  <p className="text-sm text-f-mu">{c.idea}</p>
                  <div className="mt-1.5">
                    <TierChip c={c} />
                  </div>
                </div>
                <AlertSwitch c={c} owner={owner} />
              </div>
              {c.train && c.test ? (
                <>
                  <Curve curve={c.curve} split={c.split} up={Number(c.test.pnl) > 0} tall />
                  <div className="mt-3 grid grid-cols-2 gap-3">
                    <Period title="Train 2021–24" s={c.train} />
                    <Period title="Test since 2025" s={c.test} strong />
                  </div>
                  <div className="mt-3 rounded-lg border border-f-ln p-2.5">
                    <p className="text-[10px] uppercase tracking-wide text-f-z">Rule for live alerts</p>
                    <Checks c={c} />
                  </div>
                  <ByDayType c={c} desktop />
                  <Footer c={c} />
                  <Trades k={c.key} tall />
                </>
              ) : (
                <Waiting />
              )}
            </motion.section>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

function Footer({ c }: { c: StrategyCard }) {
  const skipped = Object.entries(c.skipped).filter(([, n]) => n > 0);
  return (
    <p className="mt-3 text-[11px] text-f-z">
      {c.days.toLocaleString("en-IN")} days · {c.first_day && dayLabel(c.first_day)} – {c.last_day && dayLabel(c.last_day)}
      {skipped.length > 0 && <> · Skipped: {skipped.map(([k, n]) => `${n} × ${skipLabel(k)}`).join(" · ")}</>}
    </p>
  );
}

/** Phone: the leaderboard as rows; a tap opens the strategy's own page. */
function PhoneList({ items }: { items: StrategyCard[] }) {
  const b = useBoard(items);
  return (
    <>
      <div className="mt-4">
        <Controls items={items} {...b} />
      </div>
      <motion.div variants={list} initial="hidden" animate="show" className="mt-3 flex flex-col gap-2" data-testid="strategy-list">
        {b.rows.map(({ c, rank }) => (
          <motion.div key={c.key} variants={item} data-testid={`card-${c.key}`}>
            <Link
              href={`/fno/strategies?s=${c.key}`}
              className="flex w-full min-w-0 items-center gap-3 rounded-xl border border-f-ln bg-f-pn px-3 py-3 text-left transition-colors hover:border-f-ln2"
            >
              <span className="w-5 flex-none text-center">
                <Rank n={rank} />
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-sm font-bold">{c.name}</h2>
                <div className="mt-1 flex items-center gap-1.5">
                  <TierChip c={c} />
                  {c.group && <span className="truncate text-[10px] text-f-z">{c.group}</span>}
                </div>
                <AlertTag c={c} />
              </div>
              <Gist c={c} compact />
            </Link>
          </motion.div>
        ))}
      </motion.div>
    </>
  );
}

/** Phone: one strategy on its own page (Back returns to the list). */
function PhoneDetail({ c, owner }: { c: StrategyCard | undefined; owner: boolean }) {
  const back = (
    <Link href="/fno/strategies" className="inline-flex items-center gap-1 py-2.5 text-sm font-semibold text-f-mu hover:text-f-tx">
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
  return (
    <motion.section initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.22 }} data-testid="strategy-page">
      {back}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-bold">{c.name}</h1>
          <p className="text-xs text-f-mu">{c.idea}</p>
        </div>
        <AlertSwitch c={c} owner={owner} />
      </div>
      {c.train && c.test ? (
        <>
          <Curve curve={c.curve} split={c.split} up={Number(c.test.pnl) > 0} />
          <div className="mt-3 grid grid-cols-1 gap-2">
            <Period title="Train 2021–24" s={c.train} />
            <Period title="Test since 2025" s={c.test} strong />
          </div>
          <p className="mt-4 text-[10px] uppercase tracking-wide text-f-z">Rule for live alerts</p>
          <Checks c={c} />
          <ByDayType c={c} desktop={false} />
          <Footer c={c} />
          <Trades k={c.key} />
        </>
      ) : (
        <Waiting />
      )}
    </motion.section>
  );
}

const SW = 120;
const SH = 32;

/** The R curve in the closed row (hidden on narrow phones). */
function Spark({ curve, split, up, small = false }: { curve: number[]; split: number | null; up: boolean; small?: boolean }) {
  const { d, zero, xs } = useMemo(() => curvePath(curve, SW, SH, 2), [curve]);
  if (!d) return null;
  const cut = split !== null ? (xs[split] ?? SW) : SW;
  return (
    <svg viewBox={`0 0 ${SW} ${SH}`} className={`hidden h-8 flex-none sm:block ${small ? "w-[96px]" : "w-[120px]"}`} aria-hidden>
      <line x1="0" x2={SW} y1={zero} y2={zero} stroke="var(--f-ln2)" strokeDasharray="2 3" />
      <line x1={cut} x2={cut} y1="0" y2={SH} stroke="var(--f-ln2)" />
      <motion.path
        d={d}
        fill="none"
        stroke={up ? "var(--f-up)" : "var(--f-dn)"}
        strokeWidth="1.5"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 1, ease: "easeInOut", delay: 0.3 }}
      />
    </svg>
  );
}

function Waiting() {
  return (
    <div className="mt-3">
      <div className="relative h-16 overflow-hidden rounded-lg bg-f-pn2">
        <motion.div
          className="absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-f-ln2/60 to-transparent"
          animate={{ x: ["-100%", "300%"] }}
          transition={{ duration: 1.6, repeat: Infinity, ease: "linear" }}
        />
      </div>
      <p className="mt-2 text-[11px] text-f-z">Results appear after the backtest job runs.</p>
    </div>
  );
}

const W = 600;
const H = 72;

/** Running R total over every trade: grey for the train years, green / red for the test years. */
function Curve({ curve, split, up, tall = false }: { curve: number[]; split: number | null; up: boolean; tall?: boolean }) {
  const id = useId();
  const { d, zero, xs } = useMemo(() => curvePath(curve, W, H), [curve]);
  if (!d) return null;
  const cut = split !== null ? (xs[split] ?? W) : W;
  const last = curve[curve.length - 1] ?? 0;
  const stroke = up ? "var(--f-up)" : "var(--f-dn)";
  return (
    <div className="mt-3 rounded-lg bg-f-pn2 px-2 pb-1 pt-2" data-testid="r-curve">
      <div className="mb-1 flex justify-between text-[10px] uppercase tracking-wide text-f-z">
        <span>Running total</span>
        <span className={`font-fmono font-bold ${last >= 0 ? "text-f-up" : "text-f-dn"}`}>{fmtR(last)}</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className={`w-full ${tall ? "h-44" : "h-16"}`} aria-hidden>
        <defs>
          <clipPath id={`${id}-a`}>
            <rect x="0" y="0" width={cut} height={H} />
          </clipPath>
          <clipPath id={`${id}-b`}>
            <rect x={cut} y="0" width={W - cut} height={H} />
          </clipPath>
        </defs>
        <line x1="0" x2={W} y1={zero} y2={zero} stroke="var(--f-ln2)" strokeDasharray="3 4" />
        {split !== null && (
          <line x1={cut} x2={cut} y1="0" y2={H} stroke="var(--f-z)" strokeDasharray="2 3" strokeWidth="1" />
        )}
        {/* drawn left to right by widening a clip (a dash animation breaks on a stretched svg) */}
        <clipPath id={`${id}-r`}>
          <motion.rect
            x="0"
            y="0"
            height={H}
            initial={{ width: 0 }}
            animate={{ width: W }}
            transition={{ duration: 1.2, ease: "easeInOut", delay: 0.2 }}
          />
        </clipPath>
        <g clipPath={`url(#${id}-r)`}>
          {[`${id}-a`, `${id}-b`].map((clip, i) => (
            <path
              key={clip}
              d={d}
              fill="none"
              stroke={i === 0 ? "var(--f-mu)" : stroke}
              strokeWidth="2"
              vectorEffect="non-scaling-stroke"
              clipPath={`url(#${clip})`}
            />
          ))}
        </g>
      </svg>
      <div className="flex justify-between text-[10px] text-f-z">
        <span>2021</span>
        {split !== null && <span>test from 2025</span>}
        <span>now</span>
      </div>
    </div>
  );
}

function Period({ title, s, strong = false }: { title: string; s: BtSummary; strong?: boolean }) {
  const avg = Number(s.avg_r);
  const pnl = Number(s.pnl);
  return (
    <div className={`rounded-lg border p-2.5 ${strong ? "border-f-ln2 bg-f-pn2" : "border-f-ln"}`}>
      <p className="text-[10px] uppercase tracking-wide text-f-z">{title}</p>
      <p className={`font-fmono text-xl font-bold tabular-nums ${avg > 0 ? "text-f-up" : avg < 0 ? "text-f-dn" : ""}`}>
        <CountUp value={avg} format={(n) => fmtR(n)} />
        <span className="ml-1 text-[10px] font-normal text-f-z">per trade</span>
      </p>
      <dl className="mt-1 grid grid-cols-2 gap-x-2 gap-y-0.5 font-fmono text-[11px] tabular-nums">
        <dt className="text-f-z">Trades</dt>
        <dd className="text-right">{s.trades}</dd>
        <dt className="text-f-z">Win rate</dt>
        <dd className="text-right">{Number(s.win_rate).toFixed(0)}%</dd>
        <dt className="text-f-z">Profit factor</dt>
        <dd className="text-right">{s.profit_factor ?? "—"}</dd>
        <dt className="text-f-z">Drawdown</dt>
        <dd className="text-right">{Number(s.max_dd_r).toFixed(1)}R</dd>
        <dt className="text-f-z">P&amp;L</dt>
        <dd className={`text-right font-bold ${pnl > 0 ? "text-f-up" : pnl < 0 ? "text-f-dn" : ""}`}>
          {rupees(s.pnl, true)}
        </dd>
      </dl>
    </div>
  );
}

function Checks({ c, single = false }: { c: StrategyCard; single?: boolean }) {
  return (
    <ul
      className={`grid gap-1 ${single ? "mt-2 grid-cols-1" : "mt-3 grid-cols-1 sm:grid-cols-2"}`}
      data-testid="pass-checks"
    >
      {c.checks.map((k, i) => (
        <motion.li
          key={k.label}
          initial={{ opacity: 0, x: -6 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ delay: 0.3 + i * 0.05 }}
          className="flex items-center gap-2 text-[11px]"
          title={`Needs ${k.need}`}
        >
          <span
            className={`grid h-4 w-4 flex-none place-items-center rounded-full text-[9px] font-black ${k.ok ? "bg-f-up/20 text-f-up" : "bg-f-dn/20 text-f-dn"}`}
            aria-label={k.ok ? "met" : "not met"}
          >
            {k.ok ? "✓" : "✕"}
          </span>
          <span className="min-w-0 truncate text-f-mu">{k.label}</span>
          <span className={`ml-auto font-fmono tabular-nums ${k.ok ? "text-f-tx" : "text-f-dn"}`}>
            {checkValue(k.value)}
          </span>
        </motion.li>
      ))}
    </ul>
  );
}

function Trades({ k, tall = false }: { k: string; tall?: boolean }) {
  const q = useQuery({
    queryKey: ["fno-strategy-trades", k],
    queryFn: () => endpoints.fnoStrategyTrades(k),
    staleTime: 10 * 60_000,
  });
  const all = useMemo(() => q.data?.trades ?? [], [q.data]);
  const ys = useMemo(() => years(all), [all]);
  const net = useMemo(() => yearPnl(all), [all]);
  const [year, setYear] = useState<string | null>(null);
  const y = year ?? ys[0] ?? "";
  if (q.error) return <p className="mt-3 text-xs text-f-dn">{q.error.message}</p>;
  if (!q.data) return <p className="mt-3 text-xs text-f-mu">Loading…</p>;
  const shown = all.filter((t) => t.day.startsWith(y)).reverse();
  return (
    <div className="mt-3">
      <div className="mb-2 flex flex-wrap gap-1">
        {ys.map((x) => (
          <button
            key={x}
            type="button"
            onClick={() => setYear(x)}
            data-testid={`year-${x}`}
            className={`flex flex-col items-center rounded px-2 py-0.5 text-xs font-semibold leading-tight transition-colors ${x === y ? "bg-f-am text-f-on" : "border border-f-ln2 text-f-mu hover:text-f-tx"}`}
          >
            {x}
            <span
              className={`font-fmono text-[10px] tabular-nums ${x === y ? "" : (net[x] ?? 0) >= 0 ? "text-f-up" : "text-f-dn"}`}
            >
              {(net[x] ?? 0) >= 0 ? "+" : ""}
              {shortRupees(net[x] ?? 0)}
            </span>
          </button>
        ))}
      </div>
      <div className={`overflow-auto ${tall ? "max-h-[440px]" : "max-h-80"}`}>
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-f-pn text-f-z">
            <tr>
              <th className="py-1 text-left font-semibold">Day</th>
              <th className="py-1 text-left font-semibold">Option</th>
              <th className="py-1 text-right font-semibold">Buy → Sell</th>
              <th className="hidden py-1 pl-4 text-left font-semibold sm:table-cell">Exit</th>
              <th className="py-1 text-right font-semibold">R</th>
              <th className="py-1 text-right font-semibold">P&amp;L</th>
            </tr>
          </thead>
          <tbody className="font-fmono tabular-nums">
            {shown.map((t) => {
              const n = Number(t.pnl);
              return (
                <tr key={t.entry_ts} className="border-t border-f-ln" title={t.reason}>
                  <td className="whitespace-nowrap py-1">
                    {t.day.slice(5)} {clockLabel(t.entry_ts).slice(0, 5)}
                    {t.expiry_day && <span className="ml-1 text-f-mu">E</span>}
                  </td>
                  <td className={t.side === "CE" ? "text-f-ce" : "text-f-pe"}>
                    {t.strike} {t.side}
                  </td>
                  <td className="whitespace-nowrap text-right">
                    {Number(t.entry).toFixed(1)} → {Number(t.exit).toFixed(1)}
                  </td>
                  <td className="hidden pl-4 text-f-mu sm:table-cell">{EXIT_LABEL[t.exit_kind]}</td>
                  <td className={`text-right ${n > 0 ? "text-f-up" : "text-f-dn"}`}>{fmtR(t.r)}</td>
                  <td className={`whitespace-nowrap text-right ${n > 0 ? "text-f-up" : "text-f-dn"}`}>
                    {rupees(t.pnl, true)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** "Watch only", or "Alerts on" (with a red "Not passed" when it has not passed the test). */
function AlertTag({ c }: { c: StrategyCard }) {
  if (!c.alerts) return <p className="mt-0.5 text-[10px] font-semibold text-f-z">Watch only · no alerts</p>;
  return (
    <p className="mt-0.5 text-[10px] font-semibold text-f-am">
      Alerts on{!c.passed && <span className="ml-1.5 rounded bg-f-dn/15 px-1 py-px text-f-dn">Not passed</span>}
    </p>
  );
}

/** The owner's live-call switch; the friend sees its state only. */
function AlertSwitch({ c, owner }: { c: StrategyCard; owner: boolean }) {
  const qc = useQueryClient();
  const flip = useMutation({
    mutationFn: (on: boolean) => endpoints.fnoStrategyAlerts(c.key, on),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["fno-strategies"] });
      void qc.invalidateQueries({ queryKey: ["fno-calls"] });
    },
  });
  return (
    <div className="flex flex-none flex-col items-end gap-1" data-testid={`alerts-${c.key}`}>
      <label className="flex items-center gap-2 text-xs font-semibold text-f-mu">
        Live alerts
        <Switch on={c.alerts} onChange={(v) => flip.mutate(v)} disabled={!owner || flip.isPending} label="Live alerts" />
      </label>
      {c.alerts && !c.passed && <span className="rounded bg-f-dn/15 px-1.5 py-0.5 text-[10px] font-bold text-f-dn">Not passed</span>}
      {flip.error && <span className="text-[10px] text-f-dn">{flip.error.message}</span>}
    </div>
  );
}
