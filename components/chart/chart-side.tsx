"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { endpoints } from "@/lib/api";
import { ICONS, toolByKind } from "@/lib/drawings/tools";
import type { Drawing } from "@/lib/drawings/types";
import { Icon } from "@/components/chart/drawings/drawing-rail";
import { useQuotes } from "@/hooks/live";

export type LayoutId = "1" | "2v" | "2h" | "3" | "4";
export const LAYOUTS: Record<LayoutId, { n: number; label: string; grid: string; icon: string }> = {
  "1": { n: 1, label: "1 chart", grid: "grid-cols-1 grid-rows-1", icon: "M4 4h20v20H4z" },
  "2v": { n: 2, label: "2 charts side by side", grid: "grid-cols-2 grid-rows-1", icon: "M4 4h20v20H4zM14 4v20" },
  "2h": { n: 2, label: "2 charts stacked", grid: "grid-cols-1 grid-rows-2", icon: "M4 4h20v20H4zM4 14h20" },
  "3": { n: 3, label: "3 charts", grid: "grid-cols-2 grid-rows-2 [&>*:first-child]:row-span-2", icon: "M4 4h20v20H4zM14 4v20M14 14h10" },
  "4": { n: 4, label: "4 charts", grid: "grid-cols-2 grid-rows-2", icon: "M4 4h20v20H4zM14 4v20M4 14h20" },
};

/** Live list from the user's watchlists, plus a search box; clicking loads the symbol in the active chart. */
export function WatchlistPanel({ active, onPick }: { active: string; onPick: (symbol: string) => void }) {
  const qc = useQueryClient();
  const lists = useQuery({ queryKey: ["watchlists"], queryFn: endpoints.watchlists });
  const add = useMutation({
    mutationFn: async (symbol: string) => {
      const target = list ?? (await endpoints.createWatchlist("Watchlist"));
      return endpoints.addToWatchlist(target.id, symbol);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["watchlists"] }),
  });
  const [listId, setListId] = useState<number | null>(null);
  const list = lists.data?.find((l) => l.id === listId) ?? lists.data?.[0];
  const quotes = useQuotes(list?.symbols ?? [], 5000);
  const bySym = new Map((quotes.data?.quotes ?? []).map((q) => [q.symbol, q]));
  const [q, setQ] = useState("");
  const search = useQuery({ queryKey: ["search", q], queryFn: () => endpoints.search(q), enabled: q.trim().length >= 1 });

  return (
    <div className="flex h-full flex-col" aria-label="Watchlist panel">
      <div className="border-b border-zinc-800 p-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search symbol for this chart"
          aria-label="Search symbol for this chart"
          className="h-8 w-full rounded-md border border-zinc-700 bg-transparent px-2 text-sm outline-none focus:border-sky-500"
        />
      </div>
      {q.trim() ? (
        <ul className="min-h-0 flex-1 overflow-y-auto">
          {(search.data ?? []).slice(0, 30).map((s) => (
            <li key={s.symbol}>
              <button
                type="button"
                onClick={() => {
                  onPick(s.symbol);
                  setQ("");
                }}
                className="flex w-full flex-col px-3 py-1.5 text-left hover:bg-zinc-900"
              >
                <span className="text-sm font-medium">{s.symbol}</span>
                <span className="truncate text-xs text-zinc-500">{s.name}</span>
              </button>
            </li>
          ))}
          {search.data?.length === 0 && <li className="px-3 py-3 text-sm text-zinc-500">No match.</li>}
        </ul>
      ) : (
        <>
          {(lists.data?.length ?? 0) > 1 && (
            <select
              aria-label="Watchlist"
              value={list?.id}
              onChange={(e) => setListId(Number(e.target.value))}
              className="m-2 h-8 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-sm"
            >
              {lists.data?.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          )}
          <ul className="min-h-0 flex-1 overflow-y-auto">
            {(list?.symbols ?? []).map((s) => {
              const qt = bySym.get(s);
              const up = Number(qt?.change_pct ?? 0) >= 0;
              return (
                <li key={s}>
                  <button
                    type="button"
                    onClick={() => onPick(s)}
                    aria-current={s === active}
                    className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-zinc-900 ${s === active ? "bg-zinc-900" : ""}`}
                  >
                    <span className="flex-1 truncate font-medium">{s}</span>
                    <span className="tabular-nums">{qt?.ltp ?? "—"}</span>
                    <span className={`w-16 text-right text-xs tabular-nums ${up ? "text-emerald-400" : "text-red-400"}`}>
                      {qt ? `${up ? "+" : ""}${Number(qt.change_pct).toFixed(2)}%` : ""}
                    </span>
                  </button>
                </li>
              );
            })}
            {list && !list.symbols.length && <li className="px-3 py-3 text-sm text-zinc-500">This watchlist is empty.</li>}
            {lists.data?.length === 0 && <li className="px-3 py-3 text-sm text-zinc-500">No watchlist yet.</li>}
          </ul>
          {lists.isSuccess && !list?.symbols.includes(active) && (
            <button
              type="button"
              onClick={() => add.mutate(active)}
              disabled={add.isPending}
              className="m-2 h-9 rounded-md border border-dashed border-zinc-700 text-sm text-zinc-300 hover:border-sky-500/60 hover:text-sky-300 disabled:opacity-50"
            >
              + Add {active} to {list?.name ?? "a new watchlist"}
            </button>
          )}
          {add.isError && <p className="px-3 pb-2 text-xs text-red-400">{(add.error as Error).message}</p>}
        </>
      )}
    </div>
  );
}

export type TreeApi = {
  drawings: Drawing[];
  selectedId: string | null;
  update: (d: Drawing) => void;
  remove: (id: string) => void;
  select: (id: string | null) => void;
};

/** Every drawing on the active chart, newest first, with show / lock / remove. */
export function ObjectTree({ api }: { api: TreeApi | null }) {
  const items = [...(api?.drawings ?? [])].reverse();
  const btn = "grid h-7 w-7 place-items-center rounded text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100";
  return (
    <div className="flex h-full flex-col" aria-label="Object tree">
      <p className="border-b border-zinc-800 px-3 py-2 text-xs text-zinc-500">{items.length} drawing{items.length === 1 ? "" : "s"} on this chart</p>
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {items.map((d) => {
          const tool = toolByKind(d.kind);
          return (
            <li key={d.id} className={`group flex items-center gap-1 px-2 py-1 ${api?.selectedId === d.id ? "bg-zinc-900" : ""}`}>
              <button type="button" onClick={() => api?.select(d.id)} className={`flex min-w-0 flex-1 items-center gap-2 text-left text-sm ${d.hidden ? "text-zinc-600" : ""}`}>
                <span style={{ color: d.style.color }}>
                  <Icon d={tool?.icon ?? ICONS.tree} className="h-5 w-5" />
                </span>
                <span className="truncate">
                  {tool?.label ?? d.kind}
                  {d.style.text && tool?.options.text !== false ? ` · ${d.style.text}` : ""}
                </span>
              </button>
              <button type="button" aria-label={d.hidden ? `Show ${tool?.label}` : `Hide ${tool?.label}`} onClick={() => api?.update({ ...d, hidden: !d.hidden })} className={btn}>
                <Icon d={d.hidden ? ICONS.eyeOff : ICONS.eye} className="h-4 w-4" />
              </button>
              <button type="button" aria-label={d.locked ? `Unlock ${tool?.label}` : `Lock ${tool?.label}`} onClick={() => api?.update({ ...d, locked: !d.locked })} className={`${btn} ${d.locked ? "text-amber-300" : ""}`}>
                <Icon d={d.locked ? ICONS.lock : ICONS.unlock} className="h-4 w-4" />
              </button>
              <button type="button" aria-label={`Remove ${tool?.label}`} onClick={() => api?.remove(d.id)} className={btn}>
                <Icon d={ICONS.trash} className="h-4 w-4" />
              </button>
            </li>
          );
        })}
        {!items.length && <li className="px-3 py-6 text-sm text-zinc-500">No drawings yet. Pick a tool on the left.</li>}
      </ul>
    </div>
  );
}

export type SidePanel = "watchlist" | "tree" | null;

const STRIP = "flex w-14 flex-col items-center gap-0.5 rounded-lg py-2 text-[10px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100";

/** Right strip (desktop): Watchlist, Object tree and Layout. */
export function RightStrip({ panel, setPanel, layout, setLayout }: { panel: SidePanel; setPanel: (p: SidePanel) => void; layout: LayoutId; setLayout: (l: LayoutId) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [open]);
  const tab = (id: Exclude<SidePanel, null>, label: string, icon: string) => (
    <button type="button" aria-pressed={panel === id} onClick={() => setPanel(panel === id ? null : id)} className={`${STRIP} ${panel === id ? "bg-zinc-800 text-sky-300" : ""}`}>
      <Icon d={icon} className="h-5 w-5" />
      {label}
    </button>
  );
  return (
    <div className="hidden w-16 shrink-0 flex-col items-center gap-1 border-l border-zinc-800 py-2 md:flex" aria-label="Chart panels">
      {tab("watchlist", "Watchlist", "M8 4h12v20l-6-4-6 4z")}
      {tab("tree", "Objects", ICONS.tree)}
      <div ref={ref} className="relative mt-auto">
        <button type="button" aria-label="Layout" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={STRIP}>
          <Icon d={LAYOUTS[layout].icon} className="h-5 w-5" />
          Layout
        </button>
        {open && (
          <div className="absolute bottom-0 right-full z-[95] mr-2 w-48 rounded-xl border border-zinc-800 bg-zinc-950 p-2 shadow-2xl" role="menu" aria-label="Chart layout">
            {(Object.keys(LAYOUTS) as LayoutId[]).map((id) => (
              <button
                key={id}
                type="button"
                role="menuitemradio"
                aria-checked={layout === id}
                onClick={() => {
                  setLayout(id);
                  setOpen(false);
                }}
                className={`flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left text-sm hover:bg-zinc-900 ${layout === id ? "text-sky-300" : ""}`}
              >
                <Icon d={LAYOUTS[id].icon} className="h-6 w-6" />
                {LAYOUTS[id].label}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
