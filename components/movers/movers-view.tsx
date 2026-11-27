"use client";

/** All movers of a universe in one table: top gainers / losers, top by volume, 52-week high /
 * low, for large / mid / small caps, Nifty 100 or Nifty 500. Opened from the home card. */

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import { Page, RequireLogin } from "@/components/auth/require-login";
import { changeClass, Skeleton } from "@/components/common/price";
import { useLiveWindow } from "@/hooks/live";
import { endpoints } from "@/lib/api";
import { money } from "@/lib/format";
import { isTab, isUniverse, pick, TABS, UNIVERSES, universeLabel, volume, type MoverTab, type Universe } from "@/lib/movers";


export function MoversView() {
  return (
    <RequireLogin>
      <Suspense>
        <MoversPage />
      </Suspense>
    </RequireLogin>
  );
}

function MoversPage() {
  const params = useSearchParams();
  const param = (k: string) => params.get(k);
  const [universe, setUniverse] = useState<Universe>(() => {
    const u = param("u");
    return isUniverse(u) ? u : "nifty100";
  });
  const [tab, setTab] = useState<MoverTab>(() => {
    const t = param("tab");
    return isTab(t) ? t : "gainers";
  });
  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("u", universe);
    url.searchParams.set("tab", tab);
    window.history.replaceState(null, "", url.toString());
  }, [universe, tab]);
  const live = useLiveWindow();
  const q = useQuery({ queryKey: ["movers", universe], queryFn: () => endpoints.movers(universe), refetchInterval: live ? 15_000 : false, staleTime: 30_000 });
  const rows = pick(q.data?.rows ?? [], tab);
  const title = TABS.find((t) => t.id === tab)?.label ?? "";

  return (
    <Page>
      <h1 className="text-2xl font-semibold tracking-tight">{title} today</h1>
      <div className="mt-5 flex flex-wrap items-center gap-2">
        {TABS.map((t) => (
          <button key={t.id} type="button" aria-pressed={tab === t.id} onClick={() => setTab(t.id)} className={`rounded-full border px-4 py-2 text-sm transition ${tab === t.id ? "border-zinc-300 bg-zinc-800 text-white" : "border-zinc-700 text-zinc-300 hover:border-zinc-500"}`}>
            {t.label}
          </button>
        ))}
        <span className="mx-1 hidden h-6 w-px bg-zinc-700 sm:block" />
        <select aria-label="Stock list" value={universe} onChange={(e) => setUniverse(e.target.value as Universe)} className="rounded-full border border-zinc-700 bg-zinc-950 px-4 py-2 text-sm text-zinc-200 outline-none focus:border-emerald-500">
          {UNIVERSES.map((u) => (
            <option key={u.id} value={u.id}>
              {u.label}
            </option>
          ))}
        </select>
      </div>

      <div className="mt-5 overflow-hidden rounded-2xl border border-zinc-800">
        <table className="w-full text-sm">
          <thead className="bg-zinc-900/60 text-xs text-zinc-400">
            <tr>
              <th className="px-4 py-3 text-left font-medium">Company</th>
              <th className="px-4 py-3 text-right font-medium">Market price (1D)</th>
              <th className="hidden px-4 py-3 text-right font-medium sm:table-cell">{tab === "high52" || tab === "low52" ? "52W low · high" : "Volume"}</th>
            </tr>
          </thead>
          <tbody>
            {q.isLoading &&
              Array.from({ length: 8 }, (_, i) => (
                <tr key={i}>
                  <td colSpan={3} className="px-4 py-2">
                    <Skeleton className="h-10" />
                  </td>
                </tr>
              ))}
            {rows.map((m) => (
              <tr key={m.symbol} className="border-t border-zinc-800/80 hover:bg-zinc-900/50">
                <td className="px-4 py-3">
                  <Link href={`/stock/${encodeURIComponent(m.symbol)}`} className="flex items-center gap-3">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-zinc-800 text-xs font-semibold text-zinc-200">{m.symbol.slice(0, 2)}</span>
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{m.name}</span>
                      <span className="block text-xs text-zinc-500">
                        {m.symbol}
                        {m.industry ? ` · ${m.industry}` : ""}
                      </span>
                    </span>
                  </Link>
                </td>
                <td className="px-4 py-3 text-right tabular-nums">
                  <span className="block">₹{money(m.ltp)}</span>
                  <span className={`block text-xs ${changeClass(m.change_pct)}`}>
                    {Number(m.change) >= 0 ? "+" : ""}
                    {money(m.change)} ({Number(m.change_pct) >= 0 ? "+" : ""}
                    {Number(m.change_pct).toFixed(2)}%)
                  </span>
                </td>
                <td className="hidden px-4 py-3 text-right tabular-nums text-zinc-300 sm:table-cell">{tab === "high52" || tab === "low52" ? `${m.low52 ? money(m.low52) : "—"} · ${m.high52 ? money(m.high52) : "—"}` : volume(m.volume)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!q.isLoading && rows.length === 0 && (
          <p className="px-4 py-10 text-center text-sm text-zinc-500">{q.error ? (q.error as Error).message : (q.data?.rows.length ?? 0) === 0 ? `The ${universeLabel(universe)} list is being loaded; try again later.` : "No stocks here right now."}</p>
        )}
      </div>
      <p className="mt-3 text-xs text-zinc-500">
        {universeLabel(universe)} · {rows.length} stocks{q.data ? ` · updated ${q.data.time_ist.slice(11, 16)} IST` : ""}. 52W high / low = within 1% of it.
      </p>
    </Page>
  );
}
