"use client";

import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion, type Variants } from "motion/react";
import { useId, useMemo, useState } from "react";

import { RequireLogin } from "@/components/auth/require-login";
import { CountUp } from "@/components/common/count-up";
import { endpoints } from "@/lib/api";
import { rupees } from "@/lib/format";
import { clockLabel, dayLabel } from "@/lib/fno/sim";
import {
  checkValue,
  curvePath,
  EXIT_LABEL,
  fmtR,
  skipLabel,
  years,
  type BtSummary,
  type StrategyCard,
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

const CHIPS = ["Since 2021", "ATM option", "1% risk of ₹5L", "After charges + slippage", "Train 2021–24 · Test 2025 →"];

function Strategies() {
  const q = useQuery({ queryKey: ["fno-strategies"], queryFn: endpoints.fnoStrategies });
  if (q.error) return <p className="mt-20 text-center text-sm text-f-dn">{q.error.message}</p>;
  if (!q.data) return <p className="mt-20 text-center text-sm text-f-mu">Loading…</p>;
  const items = q.data.items;
  const tested = items.filter((c) => c.test);
  const days = Math.max(0, ...items.map((c) => c.days));
  const trades = tested.reduce((n, c) => n + (c.train?.trades ?? 0) + (c.test?.trades ?? 0), 0);
  const best = Math.max(...tested.map((c) => Number(c.test?.avg_r ?? -99)), -99);
  return (
    <div className="mx-auto max-w-5xl px-3 py-5 text-f-tx md:px-5">
      <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
        <h1 className="text-xl font-bold">Strategies</h1>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {CHIPS.map((c) => (
            <span key={c} className="rounded-full border border-f-ln2 bg-f-pn px-2.5 py-0.5 text-[11px] text-f-mu">
              {c}
            </span>
          ))}
        </div>
      </motion.div>
      <motion.div
        variants={list}
        initial="hidden"
        animate="show"
        className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4"
        data-testid="strategies-summary"
      >
        <Tile label="Strategies" value={items.length} format={(n) => String(Math.round(n))} />
        <Tile label="Days tested" value={days} format={(n) => Math.round(n).toLocaleString("en-IN")} />
        <Tile label="Trades tested" value={trades} format={(n) => Math.round(n).toLocaleString("en-IN")} />
        <Tile
          label="Best test average"
          value={tested.length ? best : 0}
          format={(n) => (tested.length ? fmtR(n) : "—")}
          tone={best > 0 ? "up" : best < 0 && tested.length ? "dn" : undefined}
        />
      </motion.div>
      <motion.div variants={list} initial="hidden" animate="show" className="mt-4 flex flex-col gap-2.5">
        {items.map((c) => (
          <Card key={c.key} c={c} />
        ))}
      </motion.div>
    </div>
  );
}

function Tile({
  label,
  value,
  format,
  tone,
}: {
  label: string;
  value: number;
  format: (n: number) => string;
  tone?: "up" | "dn";
}) {
  const color = tone === "up" ? "text-f-up" : tone === "dn" ? "text-f-dn" : "text-f-tx";
  return (
    <motion.div variants={item} className="rounded-xl border border-f-ln bg-f-pn px-3 py-2.5">
      <p className="text-[11px] uppercase tracking-wide text-f-z">{label}</p>
      <p className={`font-fmono text-2xl font-bold tabular-nums ${color}`}>
        <CountUp value={value} format={format} />
      </p>
    </motion.div>
  );
}

/** One strategy as a dropdown: the row shows the gist, opening it shows everything. */
function Card({ c }: { c: StrategyCard }) {
  const [open, setOpen] = useState(false);
  const [trades, setTrades] = useState(false);
  const skipped = Object.entries(c.skipped).filter(([, n]) => n > 0);
  const t = c.test;
  const avg = t ? Number(t.avg_r) : 0;
  const pnl = t ? Number(t.pnl) : 0;
  return (
    <motion.section
      variants={item}
      className={`min-w-0 overflow-hidden rounded-xl border bg-f-pn transition-colors ${open ? "border-f-ln2" : "border-f-ln hover:border-f-ln2"}`}
      data-testid={`card-${c.key}`}
    >
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex w-full items-center gap-3 px-4 py-3 text-left"
      >
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-bold">{c.name}</h2>
          <p className="truncate text-xs text-f-mu">{c.idea}</p>
          {!c.alerts && <p className="mt-0.5 text-[11px] font-semibold text-f-z">Watch only · no alerts</p>}
        </div>
        {t ? (
          <>
            <Spark curve={c.curve} split={c.split} up={pnl > 0} />
            <div className="w-[92px] flex-none text-right sm:w-[110px]">
              <p className={`font-fmono text-base font-bold tabular-nums ${avg > 0 ? "text-f-up" : avg < 0 ? "text-f-dn" : ""}`}>
                {fmtR(avg)}
              </p>
              <p className={`font-fmono text-[11px] tabular-nums ${pnl > 0 ? "text-f-up" : pnl < 0 ? "text-f-dn" : "text-f-z"}`}>
                {rupees(t.pnl, true).replace(/\.\d\d$/, "")}
              </p>
              <p className="text-[10px] text-f-z">test 2025 →</p>
            </div>
          </>
        ) : (
          <span className="text-xs text-f-z">{c.status === "outdated" ? "Rule changed" : "Not tested yet"}</span>
        )}
        <motion.span
          animate={{ rotate: open ? 0 : 180 }}
          transition={{ duration: 0.2 }}
          className="grid h-7 w-7 flex-none place-items-center rounded-full border border-f-ln2 text-xs text-f-mu"
          aria-hidden
        >
          ⌃
        </motion.span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.28, ease: "easeInOut" }}
            className="overflow-hidden"
          >
            <div className="border-t border-f-ln px-4 pb-4">
              {c.train && c.test ? (
                <>
                  <Curve curve={c.curve} split={c.split} up={pnl > 0} />
                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <Period title="Train 2021–24" s={c.train} />
                    <Period title="Test 2025 →" s={c.test} strong />
                  </div>
                  <p className="mt-4 text-[10px] uppercase tracking-wide text-f-z">Rule for live alerts</p>
                  <Checks c={c} />
                  {skipped.length > 0 && (
                    <p className="mt-2 text-[11px] text-f-z">
                      Skipped: {skipped.map(([k, n]) => `${n} × ${skipLabel(k)}`).join(" · ")}
                    </p>
                  )}
                  <div className="mt-3 flex items-center justify-between gap-2 text-[11px] text-f-z">
                    <span>
                      {c.days.toLocaleString("en-IN")} days · {c.first_day && dayLabel(c.first_day)} –{" "}
                      {c.last_day && dayLabel(c.last_day)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setTrades(!trades)}
                      className="rounded-md border border-f-ln2 px-2.5 py-1 text-xs font-semibold text-f-tx transition-colors hover:border-f-tx"
                    >
                      Trades {trades ? "⌃" : "⌄"}
                    </button>
                  </div>
                  <AnimatePresence initial={false}>
                    {trades && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.25 }}
                        className="overflow-hidden"
                      >
                        <Trades k={c.key} />
                      </motion.div>
                    )}
                  </AnimatePresence>
                </>
              ) : (
                <Waiting />
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.section>
  );
}

const SW = 120;
const SH = 32;

/** The R curve in the closed row (hidden on narrow phones). */
function Spark({ curve, split, up }: { curve: number[]; split: number | null; up: boolean }) {
  const { d, zero, xs } = useMemo(() => curvePath(curve, SW, SH, 2), [curve]);
  if (!d) return null;
  const cut = split !== null ? (xs[split] ?? SW) : SW;
  return (
    <svg viewBox={`0 0 ${SW} ${SH}`} className="hidden h-8 w-[120px] flex-none sm:block" aria-hidden>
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
function Curve({ curve, split, up }: { curve: number[]; split: number | null; up: boolean }) {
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
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-16 w-full" aria-hidden>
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
        {[`${id}-a`, `${id}-b`].map((clip, i) => (
          <motion.path
            key={clip}
            d={d}
            fill="none"
            stroke={i === 0 ? "var(--f-mu)" : stroke}
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
            clipPath={`url(#${clip})`}
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 1.2, ease: "easeInOut", delay: 0.2 }}
          />
        ))}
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

function Checks({ c }: { c: StrategyCard }) {
  return (
    <ul className="mt-3 grid grid-cols-1 gap-1 sm:grid-cols-2" data-testid="pass-checks">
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

function Trades({ k }: { k: string }) {
  const q = useQuery({
    queryKey: ["fno-strategy-trades", k],
    queryFn: () => endpoints.fnoStrategyTrades(k),
    staleTime: 10 * 60_000,
  });
  const all = useMemo(() => q.data?.trades ?? [], [q.data]);
  const ys = useMemo(() => years(all), [all]);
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
            className={`rounded px-2 py-0.5 text-xs font-semibold transition-colors ${x === y ? "bg-f-am text-f-on" : "border border-f-ln2 text-f-mu hover:text-f-tx"}`}
          >
            {x}
          </button>
        ))}
      </div>
      <div className="max-h-80 overflow-auto">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-f-pn text-f-z">
            <tr>
              <th className="py-1 text-left font-semibold">Day</th>
              <th className="py-1 text-left font-semibold">Option</th>
              <th className="py-1 text-right font-semibold">Buy → Sell</th>
              <th className="hidden py-1 text-left font-semibold sm:table-cell">Exit</th>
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
                  <td className="hidden text-f-mu sm:table-cell">{EXIT_LABEL[t.exit_kind]}</td>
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
