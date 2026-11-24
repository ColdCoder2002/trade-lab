"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { endpoints } from "@/lib/api";
import type { Brokerage, BrokerProfile } from "@/lib/backtest/types";
import { Sheet } from "@/components/backtest/sheet";

type Side = { mode: "flat" | "pct"; flat: string; pct: string; cap: string; minimum: string };

const fromBrokerage = (b?: Brokerage): Side =>
  b?.flat !== null && b?.flat !== undefined
    ? { mode: "flat", flat: b.flat, pct: "0.03", cap: "20", minimum: "0" }
    : { mode: "pct", flat: "20", pct: b?.pct ?? "0.03", cap: b?.cap ?? "", minimum: b?.minimum ?? "0" };

const toBrokerage = (s: Side): Brokerage =>
  s.mode === "flat" ? { flat: s.flat || "0", pct: "0", cap: null, minimum: "0" } : { flat: null, pct: s.pct || "0", cap: s.cap.trim() ? s.cap : null, minimum: s.minimum || "0" };

const box = "w-full rounded-lg border border-zinc-800 bg-zinc-900/60 px-2.5 py-1.5 text-sm tabular-nums text-zinc-100 outline-none focus:border-emerald-500";

function SideFields({ title, hint, v, onChange }: { title: string; hint: string; v: Side; onChange: (v: Side) => void }) {
  const set = (p: Partial<Side>) => onChange({ ...v, ...p });
  return (
    <fieldset className="space-y-2 rounded-xl border border-zinc-800 p-3">
      <legend className="px-1 text-xs font-semibold text-zinc-300">{title}</legend>
      <p className="text-[11px] text-zinc-500">{hint}</p>
      <div className="flex gap-1">
        {(["flat", "pct"] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={v.mode === m}
            onClick={() => set({ mode: m })}
            className={`rounded-md px-2.5 py-1 text-xs ${v.mode === m ? "bg-emerald-600 on-accent" : "bg-zinc-900 text-zinc-300 hover:bg-zinc-800"}`}
          >
            {m === "flat" ? "₹ per order" : "% of order value"}
          </button>
        ))}
      </div>
      {v.mode === "flat" ? (
        <label className="block text-xs text-zinc-400">
          <span className="mb-1 block">₹ per executed order (0 = free)</span>
          <input inputMode="decimal" aria-label={`${title} rupees per order`} value={v.flat} onChange={(e) => set({ flat: e.target.value })} className={box} />
        </label>
      ) : (
        <div className="grid grid-cols-3 gap-2 text-xs text-zinc-400">
          <label className="block">
            <span className="mb-1 block">%</span>
            <input inputMode="decimal" aria-label={`${title} percent`} value={v.pct} onChange={(e) => set({ pct: e.target.value })} className={box} />
          </label>
          <label className="block">
            <span className="mb-1 block">Max ₹</span>
            <input inputMode="decimal" aria-label={`${title} max rupees`} placeholder="none" value={v.cap} onChange={(e) => set({ cap: e.target.value })} className={box} />
          </label>
          <label className="block">
            <span className="mb-1 block">Min ₹</span>
            <input inputMode="decimal" aria-label={`${title} min rupees`} value={v.minimum} onChange={(e) => set({ minimum: e.target.value })} className={box} />
          </label>
        </div>
      )}
    </fieldset>
  );
}

/** Editor for the user's own brokerage plan ("My charges" in the broker list). */
export function BrokerSheet({ current, onClose, onSaved }: { current: BrokerProfile | null; onClose: () => void; onSaved: (exists: boolean) => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(current?.name ?? "My broker");
  const [cnc, setCnc] = useState<Side>(fromBrokerage(current?.cnc));
  const [mis, setMis] = useState<Side>(fromBrokerage(current?.mis));
  const [dp, setDp] = useState(current?.dp_charge ?? "13.5");
  const done = (exists: boolean) => {
    void qc.invalidateQueries({ queryKey: ["backtest-options"] });
    onSaved(exists);
  };
  const save = useMutation({
    mutationFn: () => endpoints.saveBrokerProfile({ name: name.trim() || "My broker", cnc: toBrokerage(cnc), mis: toBrokerage(mis), dp_charge: dp || "0" }),
    onSuccess: () => done(true),
  });
  const remove = useMutation({ mutationFn: endpoints.deleteBrokerProfile, onSuccess: () => done(false) });

  return (
    <Sheet
      title="My broker charges"
      onClose={onClose}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          {current ? (
            <button type="button" onClick={() => remove.mutate()} disabled={remove.isPending} className="text-xs text-red-400 hover:underline">
              Remove
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="rounded-lg px-3 py-1.5 text-sm text-zinc-400 hover:bg-zinc-900">
              Cancel
            </button>
            <button type="button" onClick={() => save.mutate()} disabled={save.isPending} className="rounded-lg bg-emerald-600 px-4 py-1.5 text-sm font-medium on-accent hover:bg-emerald-500 disabled:opacity-60">
              Save charges
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-3">
        <p className="text-xs text-zinc-500">Only the broker&apos;s own fees. Government charges (STT, stamp duty, exchange, SEBI, GST) are always added at the rates of each trade date.</p>
        <label className="block text-xs text-zinc-400">
          <span className="mb-1 block">Name</span>
          <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} aria-label="Broker name" className={box} />
        </label>
        <SideFields title="Delivery (CNC)" hint="1D / 1W backtests" v={cnc} onChange={setCnc} />
        <SideFields title="Intraday (MIS)" hint="1h / 15m backtests" v={mis} onChange={setMis} />
        <label className="block text-xs text-zinc-400">
          <span className="mb-1 block">DP charge, ₹ per stock per sell day (delivery)</span>
          <input inputMode="decimal" aria-label="DP charge" value={dp} onChange={(e) => setDp(e.target.value)} className={box} />
        </label>
        {(save.error ?? remove.error) && <p className="text-xs text-red-400">{((save.error ?? remove.error) as Error).message}</p>}
      </div>
    </Sheet>
  );
}
