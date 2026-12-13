"use client";

import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { RequireLogin } from "@/components/auth/require-login";
import { endpoints } from "@/lib/api";
import { rupees } from "@/lib/format";
import { clockLabel, dayLabel } from "@/lib/fno/sim";
import {
  EXIT_LABEL,
  fmtR,
  skipLabel,
  verdict,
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

function Strategies() {
  const q = useQuery({ queryKey: ["fno-strategies"], queryFn: endpoints.fnoStrategies });
  if (q.error) return <p className="mt-20 text-center text-sm text-f-dn">{q.error.message}</p>;
  if (!q.data) return <p className="mt-20 text-center text-sm text-f-mu">Loading…</p>;
  return (
    <div className="mx-auto max-w-6xl px-3 py-5 text-f-tx md:px-5">
      <h1 className="text-xl font-bold">Strategies</h1>
      <p className="mb-5 mt-1 text-xs text-f-mu">
        Every stored day since 2021 · buys the ATM option · 1% risk of ₹5L · after charges and slippage ·
        train 2021–24, test 2025 on · only a PASS can send live calls
      </p>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {q.data.items.map((c) => (
          <Card key={c.key} c={c} />
        ))}
      </div>
    </div>
  );
}

const TONE = {
  pass: "bg-f-up/15 text-f-up border-f-up/40",
  fail: "bg-f-dn/15 text-f-dn border-f-dn/40",
  idle: "bg-f-ln2/40 text-f-mu border-f-ln2",
} as const;

function Card({ c }: { c: StrategyCard }) {
  const [open, setOpen] = useState(false);
  const v = verdict(c);
  const skipped = Object.entries(c.skipped).filter(([, n]) => n > 0);
  return (
    <section className="min-w-0 rounded-xl border border-f-ln bg-f-pn p-4" data-testid={`card-${c.key}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-bold">{c.name}</h2>
          <p className="text-xs text-f-mu">{c.idea}</p>
          {!c.alerts && <p className="mt-0.5 text-[11px] font-semibold text-f-z">Watch only · no alerts</p>}
        </div>
        <span className={`whitespace-nowrap rounded border px-2 py-0.5 text-xs font-extrabold ${TONE[v.tone]}`}>
          {v.label}
        </span>
      </div>
      {c.train && c.test && (
        <>
          <Numbers train={c.train} test={c.test} />
          {c.reasons.length > 0 && (
            <ul className="mt-3 space-y-0.5 text-xs text-f-dn">
              {c.reasons.map((r) => (
                <li key={r}>✕ {r}</li>
              ))}
            </ul>
          )}
          {skipped.length > 0 && (
            <p className="mt-2 text-xs text-f-z">
              Skipped: {skipped.map(([k, n]) => `${n} × ${skipLabel(k)}`).join(" · ")}
            </p>
          )}
          <div className="mt-3 flex items-center justify-between gap-2 text-xs text-f-z">
            <span>
              {c.days} days · {c.first_day && dayLabel(c.first_day)} – {c.last_day && dayLabel(c.last_day)}
            </span>
            <button
              type="button"
              onClick={() => setOpen(!open)}
              className="rounded-md border border-f-ln2 px-2.5 py-1 font-semibold text-f-tx hover:border-f-am"
            >
              Trades {open ? "▴" : "▾"}
            </button>
          </div>
          {open && <Trades k={c.key} />}
        </>
      )}
    </section>
  );
}

function Numbers({ train, test }: { train: BtSummary; test: BtSummary }) {
  const rows: [string, (s: BtSummary) => string, (s: BtSummary) => number][] = [
    ["Trades", (s) => String(s.trades), () => 0],
    ["Win rate", (s) => `${Number(s.win_rate).toFixed(0)}%`, () => 0],
    ["Average per trade", (s) => fmtR(s.avg_r), (s) => Number(s.avg_r)],
    ["Profit factor", (s) => s.profit_factor ?? "—", () => 0],
    ["Worst drawdown", (s) => `${Number(s.max_dd_r).toFixed(1)}R`, () => 0],
    ["P&L after charges", (s) => rupees(s.pnl, true), (s) => Number(s.pnl)],
  ];
  const tone = (n: number) => (n > 0 ? "text-f-up" : n < 0 ? "text-f-dn" : "");
  return (
    <table className="mt-3 w-full text-sm">
      <thead>
        <tr className="text-xs text-f-z">
          <th className="py-1 text-left font-semibold" />
          <th className="py-1 text-right font-semibold">Train 2021–24</th>
          <th className="py-1 text-right font-semibold">Test 2025 on</th>
        </tr>
      </thead>
      <tbody className="font-fmono tabular-nums">
        {rows.map(([label, f, sign]) => (
          <tr key={label} className="border-t border-f-ln">
            <td className="py-1 font-sans text-f-mu">{label}</td>
            <td className={`py-1 text-right ${tone(sign(train))}`}>{f(train)}</td>
            <td className={`py-1 text-right font-bold ${tone(sign(test))}`}>{f(test)}</td>
          </tr>
        ))}
      </tbody>
    </table>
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
            className={`rounded px-2 py-0.5 text-xs font-semibold ${x === y ? "bg-f-am text-f-on" : "border border-f-ln2 text-f-mu"}`}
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
                  <td className="whitespace-nowrap py-1 font-sans">
                    {t.day.slice(5)} {clockLabel(t.entry_ts).slice(0, 5)}
                    {t.expiry_day && <span className="ml-1 text-f-am">E</span>}
                  </td>
                  <td className={t.side === "CE" ? "text-f-ce" : "text-f-pe"}>
                    {t.strike} {t.side}
                  </td>
                  <td className="whitespace-nowrap text-right">
                    {Number(t.entry).toFixed(1)} → {Number(t.exit).toFixed(1)}
                  </td>
                  <td className="hidden font-sans text-f-mu sm:table-cell">{EXIT_LABEL[t.exit_kind]}</td>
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
