"use client";

import { useState } from "react";

import { rupees, signed } from "@/lib/format";
import type { BacktestResult, TaxYear } from "@/lib/backtest/types";

const RULES: { title: string; body: string }[] = [
  {
    title: "STCG: short-term capital gain (delivery, held 12 months or less)",
    body: "Taxed at 20% for sales from 23 July 2024 (15% before). The gain is sell value − buy value − charges, except STT, which cannot be deducted.",
  },
  {
    title: "LTCG: long-term capital gain (delivery, held more than 12 months)",
    body: "Taxed at 12.5% for sales from 23 July 2024 (10% before), only on the part above the yearly exemption.",
  },
  {
    title: "LTCG exemption",
    body: "The first ₹1.25 lakh of long-term gains in a financial year is tax free (₹1 lakh up to FY 2023-24).",
  },
  {
    title: "Intraday (speculative business income)",
    body: "Intraday profits are added to your income and taxed at your slab rate (set in Advanced). Every charge, STT included, counts as an expense. Intraday losses can only be set off against intraday profits.",
  },
  {
    title: "Set-off of losses",
    body: "A short-term loss reduces short-term gains first, then long-term gains. A long-term loss can only reduce long-term gains. The test sets losses off against the highest-taxed gains first.",
  },
  {
    title: "Carry forward",
    body: "Losses that are not used in a year move to later years: capital losses for 8 years, intraday losses for 4 years (you must file your return on time to keep them).",
  },
  {
    title: "Cess and what is left out",
    body: "4% health and education cess is added on the tax. Surcharge, rebates (87A), other income and the 2018 grandfathering rule are not included, so this is an estimate. Open trades are not taxed until sold.",
  },
];

function YearCard({ y }: { y: TaxYear }) {
  const rows: [string, string][] = [
    ["Short-term result", y.stcg],
    ["Long-term result", y.ltcg],
    ["Intraday result", y.speculative],
    ["Losses set off", y.losses_used],
    ["LTCG exemption used", y.exemption_used],
    ["Tax on STCG", y.tax_stcg],
    ["Tax on LTCG", y.tax_ltcg],
    ["Tax on intraday", y.tax_speculative],
    ["Cess 4%", y.cess],
  ];
  return (
    <div className="rounded-xl border border-zinc-800 p-3 text-sm">
      <div className="mb-2 flex items-baseline justify-between">
        <span className="font-semibold">FY {y.fy}</span>
        <span className="tabular-nums">
          Tax <span className="font-semibold">{rupees(y.total)}</span>
        </span>
      </div>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs tabular-nums">
        {rows
          .filter(([, v]) => Number(v) !== 0)
          .map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-zinc-500">{k}</dt>
              <dd className="text-right">{rupees(v, k.endsWith("result"))}</dd>
            </div>
          ))}
      </dl>
      {Number(y.carry_forward) > 0 && <p className="mt-2 text-[11px] text-amber-400">Losses carried to next years: {rupees(y.carry_forward)}</p>}
      {y.rates.length > 0 && <p className="mt-1 text-[11px] text-zinc-500">Rates used: {y.rates.join(", ")}</p>}
    </div>
  );
}

export function TaxPanel({ r }: { r: BacktestResult }) {
  const [open, setOpen] = useState<number | null>(null);
  const t = r.tax;
  const net = Number(r.summary.net_pnl);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2 text-center">
        {(
          [
            ["Profit after charges", rupees(r.summary.net_pnl, true), net >= 0],
            ["Estimated tax", rupees(t.total), true],
            ["After tax", `${rupees(t.after_tax_pnl, true)} (${signed(t.after_tax_return_pct)}%)`, Number(t.after_tax_pnl) >= 0],
          ] as const
        ).map(([label, value, good]) => (
          <div key={label} className="rounded-xl border border-zinc-800 p-3">
            <div className="text-[11px] text-zinc-500">{label}</div>
            <div className={`text-sm font-semibold tabular-nums sm:text-base ${label === "Estimated tax" ? "" : good ? "text-emerald-400" : "text-red-400"}`}>{value}</div>
          </div>
        ))}
      </div>
      {r.product === "MIS" && <p className="text-xs text-zinc-500">Intraday profits taxed at your {t.slab_pct}% slab (change it in Advanced).</p>}
      {t.years.length ? (
        <div className="grid gap-2 md:grid-cols-2">
          {t.years.map((y) => (
            <YearCard key={y.fy} y={y} />
          ))}
        </div>
      ) : (
        <p className="text-sm text-zinc-500">No closed trades, so no tax.</p>
      )}
      <div>
        <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-zinc-500">How the tax is worked out</p>
        <ul className="divide-y divide-zinc-800 rounded-xl border border-zinc-800">
          {RULES.map((rule, i) => (
            <li key={rule.title}>
              <button type="button" onClick={() => setOpen(open === i ? null : i)} aria-expanded={open === i} className="flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm hover:bg-zinc-900/60">
                <span className={`text-zinc-500 transition-transform ${open === i ? "rotate-90" : ""}`}>›</span>
                {rule.title}
              </button>
              {open === i && <p className="px-9 pb-3 text-xs leading-relaxed text-zinc-400">{rule.body}</p>}
            </li>
          ))}
        </ul>
      </div>
      <p className="text-[11px] text-zinc-500">Estimate only, for learning; not tax advice. Rates follow each sale date.</p>
    </div>
  );
}
