"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { endpoints } from "@/lib/api";
import { downloadCsv } from "@/lib/backtest/csv";
import type { BacktestResult, RunItem } from "@/lib/backtest/types";
import { Sheet } from "@/components/backtest/sheet";

const btn = "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition-colors disabled:opacity-50";

/** Name, notes and tags of a run. */
export function RunDetailsSheet({
  initial,
  onSave,
  onClose,
  busy,
}: {
  initial: { name: string; notes: string; tags: string[] };
  onSave: (v: { name: string; notes: string; tags: string[] }) => void;
  onClose: () => void;
  busy: boolean;
}) {
  const [name, setName] = useState(initial.name);
  const [notes, setNotes] = useState(initial.notes);
  const [tags, setTags] = useState(initial.tags.join(", "));
  const box = "w-full rounded-lg border border-zinc-800 bg-zinc-900/60 px-2.5 py-1.5 text-sm text-zinc-100 outline-none focus:border-emerald-500";
  return (
    <Sheet
      title="Run details"
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg px-3 py-1.5 text-sm text-zinc-400 hover:bg-zinc-900">
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onSave({ name, notes, tags: tags.split(",").map((t) => t.trim()).filter(Boolean) })}
            className="rounded-lg bg-emerald-600 px-4 py-1.5 text-sm font-medium on-accent hover:bg-emerald-500 disabled:opacity-60"
          >
            Save
          </button>
        </div>
      }
    >
      <div className="space-y-3 text-xs text-zinc-400">
        <label className="block">
          <span className="mb-1 block">Name</span>
          <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="e.g. RSI on Reliance, tight stop" className={box} aria-label="Run name" />
        </label>
        <label className="block">
          <span className="mb-1 block">Tags (comma separated)</span>
          <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="swing, nifty 50, idea" className={box} aria-label="Run tags" />
        </label>
        <label className="block">
          <span className="mb-1 block">Notes</span>
          <textarea value={notes} maxLength={2000} rows={5} onChange={(e) => setNotes(e.target.value)} placeholder="What you learned from this run" className={box} aria-label="Run notes" />
        </label>
      </div>
    </Sheet>
  );
}

/** Save / details / CSV for the run on screen. */
export function RunActions({ r, item = null }: { r: BacktestResult; item?: RunItem | null }) {
  const qc = useQueryClient();
  const [saved, setSaved] = useState(r.saved);
  const [info, setInfo] = useState<RunItem | null>(item);
  const [editing, setEditing] = useState(false);
  const patch = useMutation({
    mutationFn: (p: Parameters<typeof endpoints.patchRun>[1]) => endpoints.patchRun(r.run_id!, p),
    onSuccess: (item) => {
      setSaved(item.saved);
      setInfo(item);
      setEditing(false);
      void qc.invalidateQueries({ queryKey: ["runs"] });
    },
  });

  return (
    <div className="flex flex-wrap items-center gap-2">
      {r.cached && (
        <span className="rounded-full border border-zinc-800 bg-zinc-900/60 px-2 py-0.5 text-[11px] text-zinc-400" title="Same stock, settings and data as an earlier run: shown from the saved result">
          ⚡ instant (same as an earlier run)
        </span>
      )}
      {r.run_id !== null && (
        <>
          <button
            type="button"
            aria-pressed={saved}
            disabled={patch.isPending}
            onClick={() => patch.mutate({ saved: !saved })}
            className={`${btn} ${saved ? "border-amber-500/50 bg-amber-500/10 text-amber-300" : "border-zinc-700 text-zinc-300 hover:bg-zinc-900"}`}
          >
            {saved ? "★ Saved" : "☆ Save run"}
          </button>
          <button type="button" onClick={() => setEditing(true)} className={`${btn} border-zinc-700 text-zinc-300 hover:bg-zinc-900`}>
            ✎ Name & notes
          </button>
        </>
      )}
      <button type="button" onClick={() => downloadCsv(r)} disabled={!r.trades.length} className={`${btn} border-zinc-700 text-zinc-300 hover:bg-zinc-900`}>
        ⤓ Trades CSV
      </button>
      {patch.error && <span className="text-xs text-red-400">{(patch.error as Error).message}</span>}
      {editing && r.run_id !== null && (
        <RunDetailsSheet
          initial={{ name: info?.name ?? "", notes: info?.notes ?? "", tags: info?.tags ?? [] }}
          busy={patch.isPending}
          onClose={() => setEditing(false)}
          onSave={(v) => patch.mutate({ ...v, saved: true })}
        />
      )}
    </div>
  );
}
