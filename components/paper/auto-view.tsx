"use client";

/** Strategy auto paper-trading: pick up to 5 daily strategies, a stock list and an amount per
 * trade; every evening new signals become orders for the next open. Big kill switch on top. */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "motion/react";
import { useState } from "react";

import { Card } from "@/components/auth/require-login";
import { Skeleton } from "@/components/common/price";
import { useToast } from "@/components/paper/toasts";
import { endpoints } from "@/lib/api";
import type { AutoSettings } from "@/lib/paper/types";

const UNIVERSE_LABEL: Record<string, string> = {
  NIFTY50: "Nifty 50",
  NIFTYNXT50: "Nifty Next 50",
  NIFTYMID100: "Nifty Midcap 100",
  WATCHLIST: "My watchlists",
};
const MAX = 5;

export function AutoView() {
  const q = useQuery({ queryKey: ["paper-auto"], queryFn: endpoints.paperAuto });
  if (!q.data) return <Skeleton className="mt-4 h-64" />;
  return <AutoForm key={q.data.strategies.join() + q.data.universe + q.data.per_trade + q.data.enabled} a={q.data} />;
}

function AutoForm({ a }: { a: AutoSettings }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [picked, setPicked] = useState<string[]>(a.strategies);
  const [universe, setUniverse] = useState(a.universe);
  const [perTrade, setPerTrade] = useState(String(Math.round(Number(a.per_trade))));
  const [filter, setFilter] = useState("");
  const done = (d: AutoSettings) => qc.setQueryData(["paper-auto"], d);
  const fail = (e: Error) => toast({ title: "Not saved", body: e.message, tone: "bad" });
  const save = useMutation({
    mutationFn: (enabled: boolean) => endpoints.paperAutoSave({ enabled, strategies: picked, universe, per_trade: perTrade || "0" }),
    onSuccess: (d) => {
      done(d);
      toast({ title: d.enabled ? "Auto-trading is on" : "Saved (auto-trading off)", tone: "info" });
    },
    onError: fail,
  });
  const kill = useMutation({
    mutationFn: endpoints.paperAutoKill,
    onSuccess: (d) => {
      done(d);
      toast({ title: "Kill switch: auto-trading stopped", body: "Pending auto buys were cancelled.", tone: "bad" });
    },
    onError: fail,
  });
  const shown = a.available.filter((s) => !filter || s.name.toLowerCase().includes(filter.toLowerCase()));
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= MAX ? p : [...p, id]));

  return (
    <div className="mt-4 space-y-4">
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 ${a.enabled ? "border-emerald-500/40 bg-emerald-500/10" : "border-zinc-800 bg-zinc-950/60"}`}
      >
        <div>
          <p className="flex items-center gap-2 font-medium">
            <span className={`h-2.5 w-2.5 rounded-full ${a.enabled ? "animate-pulse bg-emerald-400" : "bg-zinc-600"}`} />
            Auto paper-trading is {a.enabled ? "ON" : "OFF"}
          </p>
          <p className="mt-0.5 text-xs text-zinc-500">
            {a.last_run ? `Last run ${a.last_run}: ${a.last_note}` : "Runs every trading evening after the Signal Board; orders fill at the next open."}
          </p>
        </div>
        {a.enabled ? (
          <button type="button" onClick={() => kill.mutate()} disabled={kill.isPending} className="rounded-xl bg-red-600 px-5 py-2.5 text-sm font-bold uppercase tracking-wide on-accent shadow-lg hover:bg-red-500">
            Kill switch
          </button>
        ) : (
          <button type="button" onClick={() => save.mutate(true)} disabled={save.isPending || !picked.length} className="rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold on-accent hover:bg-emerald-500 disabled:opacity-40">
            Turn on
          </button>
        )}
      </motion.div>

      <Card>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-sm font-medium">Strategies ({picked.length}/{MAX})</p>
            <p className="text-xs text-zinc-500">Daily, long-only built-ins. A new entry signal buys; a new exit signal sells what auto bought.</p>
          </div>
          <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search strategies" aria-label="Search strategies" className="w-48 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-sm outline-none focus:border-zinc-600" />
        </div>
        <ul className="mt-3 grid max-h-72 gap-1.5 overflow-y-auto sm:grid-cols-2">
          {shown.map((s) => {
            const on = picked.includes(s.id);
            return (
              <li key={s.id}>
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggle(s.id)}
                  disabled={!on && picked.length >= MAX}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-sm transition disabled:opacity-40 ${on ? "border-emerald-500/50 bg-emerald-500/10 text-zinc-100" : "border-zinc-800 text-zinc-300 hover:border-zinc-600"}`}
                >
                  <span className="truncate">{s.name}</span>
                  <span className="shrink-0 text-[10px] uppercase tracking-wide text-zinc-500">{s.category.replace("_", " ")}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <p className="text-sm font-medium">Stocks to watch</p>
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            {a.universes.map((u) => (
              <button key={u} type="button" aria-pressed={universe === u} onClick={() => setUniverse(u)} className={`rounded-lg border px-3 py-1.5 text-sm ${universe === u ? "border-sky-500/50 bg-sky-500/10 text-sky-200" : "border-zinc-800 text-zinc-400 hover:text-zinc-200"}`}>
                {UNIVERSE_LABEL[u] ?? u}
              </button>
            ))}
          </div>
        </Card>
        <Card>
          <label className="block">
            <span className="text-sm font-medium">Amount per trade (₹)</span>
            <input inputMode="numeric" value={perTrade} onChange={(e) => setPerTrade(e.target.value.replace(/\D/g, ""))} aria-label="Amount per trade" className="mt-2 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm tabular-nums outline-none focus:border-zinc-600" />
          </label>
          <p className="mt-2 text-xs text-zinc-500">Delivery (CNC) market orders with each strategy&apos;s own stop-loss / target. Guard rails: at most 10 stocks open, 3 per sector, no duplicates.</p>
        </Card>
      </div>

      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={() => save.mutate(a.enabled)} disabled={save.isPending} className="rounded-lg border border-zinc-700 px-4 py-2 text-sm hover:bg-zinc-800">
          Save changes
        </button>
      </div>
      <p className="text-xs text-zinc-500">Needs one login to Trade-Lab on each trading day (your Angel session places the orders). Paper only: nothing is ever sent to the exchange.</p>
    </div>
  );
}
