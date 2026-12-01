"use client";

import { Fragment } from "react";
import { useQuery } from "@tanstack/react-query";

import { endpoints } from "@/lib/api";
import { day, intervalLabel, size, strikeStep } from "@/lib/fno/data";
import { Card, Page, RequireLogin, Spinner } from "@/components/auth/require-login";

export function FnoDataHealthView() {
  return (
    <RequireLogin>
      <Health />
    </RequireLogin>
  );
}

function Stale({ stale }: { stale: boolean }) {
  return stale ? (
    <span className="whitespace-nowrap rounded bg-amber-500/15 px-1.5 py-0.5 text-xs text-amber-400">behind</span>
  ) : (
    <span className="whitespace-nowrap rounded bg-emerald-500/15 px-1.5 py-0.5 text-xs text-emerald-400">up to date</span>
  );
}

function Days({ days }: { days: string[] }) {
  if (!days.length) return <>—</>;
  return (
    <>
      {days.map((d, i) => (
        <Fragment key={d}>
          {i > 0 && ", "}
          <span className="whitespace-nowrap">{day(d)}</span>
        </Fragment>
      ))}
    </>
  );
}

function Health() {
  const { data, error } = useQuery({ queryKey: ["fno-data-health"], queryFn: endpoints.fnoDataHealth });
  if (error) return <p className="mt-20 text-center text-sm text-red-400">{(error as Error).message}</p>;
  if (!data) return <Spinner />;
  const o = data.options;
  return (
    <Page>
      <h1 className="mb-1 text-2xl font-semibold">F&amp;O data</h1>
      <p className="mb-5 text-sm text-zinc-500">
        Last session {day(data.last_session)} · {size(data.total_kb)} stored
      </p>
      <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        {data.contracts.map((c) => (
          <Card key={c.underlying}>
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="font-semibold">{c.underlying} contracts</h2>
              <Stale stale={c.stale} />
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm" data-testid="fno-chain">
              <dt className="text-zinc-500">Lot size</dt>
              <dd className="text-right tabular-nums">{c.lot_size ?? "—"}</dd>
              <dt className="text-zinc-500">Strike step</dt>
              <dd className="text-right tabular-nums">{strikeStep(c.strike_step)}</dd>
              <dt className="text-zinc-500">Live contracts</dt>
              <dd className="text-right tabular-nums">{c.count}</dd>
              <dt className="text-zinc-500">Futures expiries</dt>
              <dd className="text-right">
                <Days days={c.futures} />
              </dd>
              <dt className="text-zinc-500">Next option expiries</dt>
              <dd className="text-right">
                <Days days={c.option_expiries} />
              </dd>
              <dt className="text-zinc-500">Scrip master</dt>
              <dd className="text-right">{day(c.updated)}</dd>
            </dl>
          </Card>
        ))}
        <Card>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="font-semibold">Options recorded · ATM ±10</h2>
            <Stale stale={o.stale} />
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm" data-testid="fno-options">
            <dt className="text-zinc-500">Trading days</dt>
            <dd className="text-right tabular-nums">{o.days}</dd>
            <dt className="text-zinc-500">Contracts</dt>
            <dd className="text-right tabular-nums">{o.contracts}</dd>
            <dt className="text-zinc-500">From – to</dt>
            <dd className="text-right">
              <span className="whitespace-nowrap">{day(o.first)}</span> – <span className="whitespace-nowrap">{day(o.last)}</span>
            </dd>
            <dt className="text-zinc-500">Size</dt>
            <dd className="text-right tabular-nums">{size(o.kb)}</dd>
          </dl>
        </Card>
        <Card className="lg:col-span-2">
          <h2 className="mb-3 font-semibold">Candles</h2>
          {data.series.length === 0 ? (
            <p className="text-sm text-zinc-500">Nothing recorded yet.</p>
          ) : (
            <>
              <ul className="divide-y divide-zinc-800/60 md:hidden" data-testid="fno-series-phone">
                {data.series.map((s) => (
                  <li key={`${s.name}-${s.interval}`} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-sm text-zinc-200">
                        {s.name} <span className="text-zinc-500">· {intervalLabel(s.interval)}</span>
                      </p>
                      <p className="truncate text-xs tabular-nums text-zinc-500">
                        {day(s.first)} – {day(s.last)} · {s.candles.toLocaleString("en-IN")} · {size(s.kb)}
                      </p>
                    </div>
                    <span className="shrink-0">
                      <Stale stale={s.stale} />
                    </span>
                  </li>
                ))}
              </ul>
              <table className="hidden w-full text-sm md:table">
                <thead className="text-left text-xs text-zinc-500">
                  <tr>
                    <th className="pb-2 font-normal">Series</th>
                    <th className="pb-2 font-normal">Interval</th>
                    <th className="pb-2 font-normal">From</th>
                    <th className="pb-2 font-normal">To</th>
                    <th className="pb-2 text-right font-normal">Candles</th>
                    <th className="pb-2 text-right font-normal">Size</th>
                    <th className="pb-2 text-right font-normal">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {data.series.map((s) => (
                    <tr key={`${s.name}-${s.interval}`} className="border-t border-zinc-800/60">
                      <td className="whitespace-nowrap py-2 pr-3 text-zinc-300">{s.name}</td>
                      <td className="whitespace-nowrap py-2 pr-3 text-zinc-400">{intervalLabel(s.interval)}</td>
                      <td className="whitespace-nowrap py-2 pr-3 text-zinc-400">{day(s.first)}</td>
                      <td className="whitespace-nowrap py-2 pr-3 text-zinc-400">{day(s.last)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{s.candles.toLocaleString("en-IN")}</td>
                      <td className="whitespace-nowrap py-2 pr-3 text-right tabular-nums text-zinc-400">{size(s.kb)}</td>
                      <td className="whitespace-nowrap py-2 text-right">
                        <Stale stale={s.stale} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </Card>
      </div>
    </Page>
  );
}
