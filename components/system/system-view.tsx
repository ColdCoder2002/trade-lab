"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";

import { endpoints } from "@/lib/api";
import { Card, Page, RequireLogin, Spinner } from "@/components/auth/require-login";

const AREA_LABEL: Record<string, string> = {
  preload_candles: "Candles: preload set (527)",
  cached_candles: "Candles: searched stocks (cache)",
  backtests: "Backtest runs",
  paper_trading: "Paper trading",
  patterns: "Patterns / screener",
  app: "Users, watchlists, drawings, audit",
  delivery: "Delivery data (NSE, 5 years)",
  fno_data: "F&O data (Nifty, VIX, futures, options)",
  overhead: "Postgres overhead",
};

function Bar({ used, max, warn }: { used: number; max: number; warn: boolean }) {
  const pct = Math.min(100, max ? (used / max) * 100 : 0);
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-800">
      <div className={`h-full rounded-full ${warn ? "bg-red-500" : "bg-emerald-500"}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function SystemView() {
  return (
    <RequireLogin>
      <Status />
    </RequireLogin>
  );
}

function Status() {
  const { data, error } = useQuery({ queryKey: ["system"], queryFn: endpoints.system });
  if (error) return <p className="mt-20 text-center text-sm text-red-400">{(error as Error).message}</p>;
  if (!data) return <Spinner />;
  return (
    <Page>
      <h1 className="mb-5 text-2xl font-semibold">System status</h1>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="mb-1 font-semibold">Database storage</h2>
          <p className="mb-3 text-sm text-zinc-500">
            {data.db_mb} MB of {data.limit_mb} MB used · {data.free_mb} MB free (keep at least {data.keep_free_mb} MB) ·{" "}
            {data.cached_stocks} searched stocks cached
          </p>
          <Bar used={data.db_mb} max={data.limit_mb - data.keep_free_mb} warn={!data.ok} />
          {data.view_only && (
            <p role="status" className="mt-2 text-xs text-red-400">
              Near the limit: new stocks are shown but not stored until space is freed.
            </p>
          )}
          <ul className="mt-4 space-y-3">
            {data.areas.map((a) => (
              <li key={a.name} className="text-sm">
                <div className="mb-1 flex justify-between gap-2">
                  <span className="text-zinc-300">{AREA_LABEL[a.name] ?? a.name}</span>
                  <span className="tabular-nums text-zinc-500">
                    {a.used_mb} / {a.budget_mb} MB
                  </span>
                </div>
                <Bar used={a.used_mb} max={a.budget_mb} warn={a.used_mb > a.budget_mb} />
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <h2 className="font-semibold">Reference data</h2>
            <Link href="/fno/data" className="tap text-sm text-sky-400 hover:underline">
              F&amp;O data →
            </Link>
          </div>
          <table className="w-full text-sm">
            <tbody>
              {data.datasets.map((d) => (
                <tr key={d.name} className="border-b border-zinc-800/60">
                  <td className="py-2 text-zinc-300">{d.name}</td>
                  <td className={`py-2 text-right tabular-nums ${d.stale ? "text-amber-400" : "text-zinc-500"}`}>
                    {d.as_of}
                    {d.stale && " · update due"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card className="lg:col-span-2">
          <h2 className="font-semibold">Last checked against the source</h2>
          <p className="mb-3 text-xs text-zinc-500">
            Rates and lists kept by hand. A GitHub issue lists them on the 1st of every month; amber means a check is overdue.
          </p>
          <ul className="divide-y divide-zinc-800/60 text-sm">
            {data.verified.map((v) => (
              <li key={v.key} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2" data-testid={`verified-${v.key}`}>
                <span className="min-w-0">
                  <span className="block text-zinc-300">{v.name}</span>
                  <span className="block text-xs text-zinc-500">{v.check}</span>
                </span>
                <span className={`shrink-0 tabular-nums ${v.due ? "text-amber-400" : "text-zinc-500"}`}>
                  {v.days === 0 ? "verified today" : `verified ${v.days} day${v.days === 1 ? "" : "s"} ago`}
                  {v.due && ` · check now (every ${v.max_age_days} days)`}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </Page>
  );
}
