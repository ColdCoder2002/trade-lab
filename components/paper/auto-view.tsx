"use client";

/** Strategy auto paper-trading: pick up to 5 daily strategies, a stock list and an amount per
 * trade; every evening new signals become orders for the next open. Big kill switch on top. */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Skeleton } from "@/components/common/price";
import { btn, btnSolid, chip } from "@/components/paper/ink";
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
  if (!q.data) return <Skeleton className="h-64" />;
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

  const status = (
    <section aria-label="Auto-trading status" className={`flex flex-wrap items-center gap-4 rounded-[10px] border p-4 md:p-5 ${a.enabled ? "border-ink-up/35 bg-ink-up/5" : "border-ink-line bg-ink-surface"}`}>
      <span className={`relative h-[30px] w-[52px] shrink-0 rounded-full ${a.enabled ? "bg-ink-up" : "bg-ink-bar"}`} aria-hidden>
        <i className={`absolute top-[3px] h-6 w-6 rounded-full bg-ink-text transition-all ${a.enabled ? "left-[25px]" : "left-[3px]"}`} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold">Auto paper-trading is {a.enabled ? "ON" : "OFF"}</p>
        {a.last_run && <p className="truncate text-[13px] text-ink-muted">Last run {a.last_run}{a.last_note ? `: ${a.last_note}` : ""}</p>}
      </div>
      {a.enabled ? (
        <button type="button" onClick={() => kill.mutate()} disabled={kill.isPending} className="min-h-11 rounded-md border border-ink-down bg-ink-down/10 px-4 text-[13px] font-bold tracking-wide text-ink-down">
          Kill switch
        </button>
      ) : (
        <button type="button" onClick={() => save.mutate(true)} disabled={save.isPending || !picked.length} className={`${btnSolid} min-h-11 px-5 disabled:opacity-40`}>
          Turn on
        </button>
      )}
    </section>
  );
  const strategies = (
    <section aria-label="Strategies" className="overflow-hidden rounded-[10px] border border-ink-line bg-ink-surface">
      <div className="flex flex-wrap items-center gap-2.5 border-b border-ink-line px-4 py-3">
        <span className="font-semibold">Strategies</span>
        <span className="font-num text-xs text-ink-muted">
          {picked.length} / {MAX}
        </span>
        <span className="flex-1" />
        <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search" aria-label="Search strategies" className="min-h-9 w-40 rounded-md border border-ink-line bg-ink-bg px-3 text-[13px] outline-none focus:border-ink-muted" />
      </div>
      <ul className="no-scrollbar grid max-h-[420px] overflow-y-auto md:grid-cols-2">
        {shown.map((st) => {
          const on = picked.includes(st.id);
          return (
            <li key={st.id} className="border-b border-ink-soft md:odd:border-r">
              <button type="button" aria-pressed={on} onClick={() => toggle(st.id)} disabled={!on && picked.length >= MAX} className={`flex min-h-[52px] w-full items-center gap-3 px-4 text-left text-sm disabled:opacity-40 ${on ? "bg-ink-raised" : "hover:bg-ink-raised"}`}>
                <span className={`grid h-5 w-5 shrink-0 place-items-center rounded text-xs font-bold ${on ? "bg-ink-text text-ink-on" : "border border-ink-bar"}`}>{on ? "✓" : ""}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{st.name}</span>
                  <span className="block text-xs text-ink-faint">{st.category.replace("_", " ")}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
  const settings = (
    <section aria-label="Auto settings" className="flex flex-col gap-3.5 rounded-[10px] border border-ink-line bg-ink-surface p-4">
      <div>
        <p className="text-xs text-ink-muted">Stock list</p>
        <div className="mt-2 grid grid-cols-2 gap-1.5">
          {a.universes.map((u) => (
            <button key={u} type="button" aria-pressed={universe === u} onClick={() => setUniverse(u)} className={`${chip(universe === u)} justify-center`}>
              {UNIVERSE_LABEL[u] ?? u}
            </button>
          ))}
        </div>
      </div>
      <label className="block">
        <span className="text-xs text-ink-muted">Amount per trade</span>
        <span className="mt-1.5 flex min-h-10 items-center rounded-md border border-ink-line bg-ink-bg px-3">
          <span className="font-num text-ink-muted">₹</span>
          <input inputMode="numeric" value={perTrade} onChange={(e) => setPerTrade(e.target.value.replace(/\D/g, ""))} aria-label="Amount per trade" className="min-w-0 flex-1 bg-transparent pl-1.5 font-num text-sm outline-none" />
        </span>
      </label>
      <button type="button" onClick={() => save.mutate(a.enabled)} disabled={save.isPending} className={`${btn} min-h-11`}>
        Save changes
      </button>
    </section>
  );

  return (
    <div className="space-y-4 md:grid md:grid-cols-[minmax(0,1fr)_300px] md:items-start md:gap-[18px] md:space-y-0">
      <div className="space-y-4">
        {status}
        {strategies}
      </div>
      {settings}
    </div>
  );
}
