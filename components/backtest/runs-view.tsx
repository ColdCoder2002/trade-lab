"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { endpoints } from "@/lib/api";
import { PERIOD_LABEL } from "@/lib/backtest/form";
import { filterRuns, runTags, sortRuns, type RunSort } from "@/lib/backtest/runs";
import type { RunItem } from "@/lib/backtest/types";
import { money } from "@/lib/format";
import { Card, Page, RequireLogin, Spinner } from "@/components/auth/require-login";
import { RunDetailsSheet } from "@/components/backtest/run-actions";
import { pct, Tag, tone } from "@/components/backtest/scan/ui";
import { istLabel } from "@/components/chart/chart-theme";

export function RunsView() {
  return (
    <RequireLogin>
      <Runs />
    </RequireLogin>
  );
}

const SORTS: { value: RunSort; label: string }[] = [
  { value: "recent", label: "Newest" },
  { value: "return", label: "Best return" },
  { value: "cagr", label: "Best CAGR" },
  { value: "drawdown", label: "Smallest drawdown" },
];

function daysLeft(iso: string | null): string {
  if (!iso) return "";
  const d = Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86400000));
  return `kept ${d} more day${d === 1 ? "" : "s"}`;
}

function RunCard({ r, onEdit }: { r: RunItem; onEdit: (r: RunItem) => void }) {
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["runs"] });
  const toggle = useMutation({ mutationFn: () => endpoints.patchRun(r.id, { saved: !r.saved }), onSuccess: refresh });
  const remove = useMutation({ mutationFn: () => endpoints.deleteRun(r.id), onSuccess: refresh });
  const s = r.summary;
  return (
    <li className="flex min-w-0 flex-col rounded-2xl border border-zinc-800/80 bg-zinc-950/60 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <a href={`/backtest?open=${r.id}`} className="block truncate font-semibold hover:text-emerald-400">
            {r.name || `${r.strategy_name} · ${r.symbol}`}
          </a>
          <div className="mt-0.5 truncate text-xs text-zinc-500">
            {r.name ? `${r.strategy_name} · ${r.symbol}` : r.symbol} · {istLabel(s.start_t, false)} → {istLabel(s.end_t, false)}
          </div>
        </div>
        <div className={`shrink-0 text-xl font-bold tabular-nums ${tone(s.return_pct)}`}>{pct(s.return_pct)}</div>
      </div>
      <div className="mt-2 flex flex-wrap gap-1">
        <Tag>{r.timeframe}</Tag>
        <Tag>{PERIOD_LABEL[r.period] ?? r.period}</Tag>
        <Tag>₹{money(s.capital).replace(".00", "")}</Tag>
        {r.tags.map((t) => (
          <Tag key={t} className="border-sky-800/50 text-sky-300">
            #{t}
          </Tag>
        ))}
      </div>
      <dl className="mt-3 grid grid-cols-4 gap-2 text-xs">
        {[
          ["CAGR", pct(s.cagr_pct), tone(s.cagr_pct)],
          ["Max DD", `−${money(s.max_drawdown_pct)}%`, "text-red-400"],
          ["Trades", String(s.trades), ""],
          ["Win rate", s.trades ? `${money(s.win_rate_pct)}%` : "—", ""],
        ].map(([k, v, c]) => (
          <div key={k} className="min-w-0">
            <dt className="text-[10px] uppercase tracking-wide text-zinc-500">{k}</dt>
            <dd className={`truncate font-medium tabular-nums ${c}`}>{v}</dd>
          </div>
        ))}
      </dl>
      {s.buy_hold_pct !== null && (
        <div className="mt-2 text-[11px] text-zinc-500">
          Buy & hold <span className={tone(s.buy_hold_pct)}>{pct(s.buy_hold_pct)}</span> · after tax <span className={tone(s.after_tax_return_pct)}>{pct(s.after_tax_return_pct)}</span>
        </div>
      )}
      {r.notes && <p className="mt-2 line-clamp-2 text-xs text-zinc-400">{r.notes}</p>}
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-3 text-xs">
        <a href={`/backtest?open=${r.id}`} className="rounded-md bg-emerald-600 px-2.5 py-1 font-medium on-accent hover:bg-emerald-500">
          Open
        </a>
        <button
          type="button"
          onClick={() => toggle.mutate()}
          disabled={toggle.isPending}
          className={`rounded-md border px-2.5 py-1 ${r.saved ? "border-amber-500/50 text-amber-300" : "border-zinc-700 text-zinc-300 hover:bg-zinc-900"}`}
        >
          {r.saved ? "★ Saved" : "☆ Save"}
        </button>
        <button type="button" onClick={() => onEdit(r)} className="rounded-md border border-zinc-700 px-2.5 py-1 text-zinc-300 hover:bg-zinc-900">
          ✎ Edit
        </button>
        {confirm ? (
          <span className="flex items-center gap-1">
            <button type="button" onClick={() => remove.mutate()} disabled={remove.isPending} className="rounded-md bg-red-600 px-2.5 py-1 font-medium on-accent hover:bg-red-500">
              Delete
            </button>
            <button type="button" onClick={() => setConfirm(false)} className="px-1.5 text-zinc-400">
              Keep
            </button>
          </span>
        ) : (
          <button type="button" onClick={() => setConfirm(true)} aria-label={`Delete ${r.name || r.strategy_name}`} className="rounded-md px-2 py-1 text-zinc-500 hover:text-red-400">
            🗑
          </button>
        )}
        {!r.saved && <span className="ml-auto text-[11px] text-zinc-500">{daysLeft(r.expires_at)}</span>}
      </div>
      {(toggle.error ?? remove.error) && <p className="mt-2 text-xs text-red-400">{((toggle.error ?? remove.error) as Error).message}</p>}
    </li>
  );
}

function Runs() {
  const qc = useQueryClient();
  const [tab, setTab] = useState<"saved" | "recent">("saved");
  const [text, setText] = useState("");
  const [tag, setTag] = useState<string | null>(null);
  const [sort, setSort] = useState<RunSort>("recent");
  const [editing, setEditing] = useState<RunItem | null>(null);
  const list = useQuery({ queryKey: ["runs", tab], queryFn: () => endpoints.runs(tab === "saved") });
  const edit = useMutation({
    mutationFn: (v: { name: string; notes: string; tags: string[] }) => endpoints.patchRun(editing!.id, v),
    onSuccess: () => {
      setEditing(null);
      void qc.invalidateQueries({ queryKey: ["runs"] });
    },
  });
  const all = useMemo(() => list.data ?? [], [list.data]);
  const tags = runTags(all);
  const shown = sortRuns(filterRuns(all, text, tag), sort);

  return (
    <Page>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold">Saved runs</h1>
          <p className="text-sm text-zinc-500">Backtests you kept, and every run of the last 30 days.</p>
        </div>
        <a href="/backtest" className="rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-medium on-accent hover:bg-emerald-500">
          + New backtest
        </a>
      </div>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div role="tablist" aria-label="Runs" className="flex rounded-lg border border-zinc-800 p-0.5">
            {(
              [
                ["saved", "★ Saved"],
                ["recent", "Recent (30 days)"],
              ] as const
            ).map(([v, label]) => (
              <button
                key={v}
                role="tab"
                aria-selected={tab === v}
                onClick={() => {
                  setTab(v);
                  setTag(null);
                }}
                className={`rounded-md px-3 py-1 text-sm ${tab === v ? "bg-zinc-800 text-zinc-100" : "text-zinc-400 hover:text-zinc-200"}`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Search stock, strategy, name, notes"
              aria-label="Search runs"
              className="w-full min-w-0 rounded-lg border border-zinc-800 bg-zinc-900/60 px-2.5 py-1.5 text-sm outline-none focus:border-emerald-500 sm:w-64"
            />
            <select aria-label="Sort runs" value={sort} onChange={(e) => setSort(e.target.value as RunSort)} className="rounded-lg border border-zinc-800 bg-zinc-900/60 px-2.5 py-1.5 text-sm">
              {SORTS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
        </div>
        {tags.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {tags.map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={tag === t}
                onClick={() => setTag(tag === t ? null : t)}
                className={`rounded-full border px-2.5 py-0.5 text-xs ${tag === t ? "border-sky-500/60 bg-sky-500/15 text-sky-300" : "border-zinc-800 text-zinc-400 hover:text-zinc-200"}`}
              >
                #{t}
              </button>
            ))}
          </div>
        )}
      </Card>

      <div className="mt-4">
        {list.isLoading && <Spinner />}
        {list.error && <p className="text-sm text-red-400">{(list.error as Error).message}</p>}
        {list.data && !shown.length && (
          <p className="rounded-2xl border border-dashed border-zinc-800 py-12 text-center text-sm text-zinc-500">
            {all.length ? "No run matches." : tab === "saved" ? "Nothing saved yet. Run a backtest and press ☆ Save run." : "No backtests in the last 30 days."}
          </p>
        )}
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3" aria-label="Runs list">
          {shown.map((r) => (
            <RunCard key={r.id} r={r} onEdit={setEditing} />
          ))}
        </ul>
      </div>

      {editing && (
        <RunDetailsSheet initial={{ name: editing.name, notes: editing.notes, tags: editing.tags }} busy={edit.isPending} onClose={() => setEditing(null)} onSave={(v) => edit.mutate(v)} />
      )}
    </Page>
  );
}
