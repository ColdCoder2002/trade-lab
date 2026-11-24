"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { endpoints, hrefFor, type Watchlist } from "@/lib/api";
import { useQuotes } from "@/hooks/live";
import { Change, LivePrice, Skeleton } from "@/components/common/price";
import { TradeButtons } from "@/components/paper/ticket-provider";
import { Card, Page, RequireLogin } from "@/components/auth/require-login";

export function WatchlistView() {
  return (
    <RequireLogin>
      <Watchlists />
    </RequireLogin>
  );
}

function Watchlists() {
  const qc = useQueryClient();
  const lists = useQuery({ queryKey: ["watchlists"], queryFn: endpoints.watchlists });
  const [activeId, setActiveId] = useState<number | null>(null);
  const all = lists.data ?? [];
  const active = all.find((l) => l.id === activeId) ?? all[0];

  const replace = (w: Watchlist) =>
    qc.setQueryData<Watchlist[]>(["watchlists"], (old = []) => old.map((l) => (l.id === w.id ? w : l)));

  const create = useMutation({
    mutationFn: (name: string) => endpoints.createWatchlist(name),
    onSuccess: (w) => {
      qc.setQueryData<Watchlist[]>(["watchlists"], (old = []) => [...old, w]);
      setActiveId(w.id);
    },
  });
  const rename = useMutation({
    mutationFn: ({ id, name }: { id: number; name: string }) => endpoints.renameWatchlist(id, name),
    onSuccess: replace,
  });
  const remove = useMutation({
    mutationFn: (id: number) => endpoints.deleteWatchlist(id),
    onSuccess: () => {
      setActiveId(null);
      return qc.invalidateQueries({ queryKey: ["watchlists"] });
    },
  });
  const addItem = useMutation({
    mutationFn: ({ id, symbol }: { id: number; symbol: string }) => endpoints.addToWatchlist(id, symbol),
    onSuccess: replace,
  });
  const removeItem = useMutation({
    mutationFn: ({ id, symbol }: { id: number; symbol: string }) => endpoints.removeFromWatchlist(id, symbol),
    onSuccess: replace,
  });
  const reorder = useMutation({
    mutationFn: ({ id, symbols }: { id: number; symbols: string[] }) => endpoints.reorderWatchlist(id, symbols),
    onMutate: ({ id, symbols }) => {
      const w = all.find((l) => l.id === id);
      if (w) replace({ ...w, symbols });
    },
    onSuccess: replace,
  });

  const error = [create, rename, remove, addItem, removeItem, reorder].find((m) => m.error)?.error as Error | undefined;

  return (
    <Page>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Watchlist</h1>
        <NewList onCreate={(name) => create.mutate(name)} disabled={all.length >= 10 || create.isPending} />
      </div>

      <div className="isolate -mx-4 mt-4 flex gap-2 overflow-x-auto px-4 pb-1" role="tablist" aria-label="Watchlists">
        {lists.isLoading && <Skeleton className="h-9 w-40" />}
        {all.map((l) => (
          <button
            key={l.id}
            role="tab"
            aria-selected={active?.id === l.id}
            onClick={() => setActiveId(l.id)}
            className={`relative shrink-0 rounded-full px-4 py-1.5 text-sm transition-colors ${
              active?.id === l.id ? "text-white" : "text-zinc-500 hover:text-zinc-200"
            }`}
          >
            {active?.id === l.id && (
              <motion.span layoutId="wl-tab" className="absolute inset-0 -z-10 rounded-full border border-zinc-700 bg-zinc-800" />
            )}
            {l.name} <span className="text-xs text-zinc-500">{l.symbols.length}</span>
          </button>
        ))}
      </div>

      {error && <p className="mt-3 text-sm text-red-400">{error.message}</p>}

      {active && (
        <Card className="mt-4">
          <ListHeader
            list={active}
            canDelete={all.length > 1}
            onRename={(name) => rename.mutate({ id: active.id, name })}
            onDelete={() => remove.mutate(active.id)}
          />
          <AddSymbol
            disabled={active.symbols.length >= 50}
            onAdd={(symbol) => addItem.mutate({ id: active.id, symbol })}
            existing={active.symbols}
          />
          <Rows
            list={active}
            onRemove={(symbol) => removeItem.mutate({ id: active.id, symbol })}
            onMove={(from, to) => {
              const s = [...active.symbols];
              const [x] = s.splice(from, 1);
              s.splice(to, 0, x);
              reorder.mutate({ id: active.id, symbols: s });
            }}
          />
        </Card>
      )}
    </Page>
  );
}

function NewList({ onCreate, disabled }: { onCreate: (name: string) => void; disabled: boolean }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  if (!editing)
    return (
      <button
        onClick={() => setEditing(true)}
        disabled={disabled}
        className="rounded-lg border border-zinc-700 px-3 py-1.5 text-sm text-zinc-300 hover:border-emerald-500/50 hover:text-emerald-300 disabled:opacity-40"
      >
        + New list
      </button>
    );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) onCreate(name.trim());
        setName("");
        setEditing(false);
      }}
      className="flex gap-2"
    >
      <input
        autoFocus
        value={name}
        maxLength={40}
        onChange={(e) => setName(e.target.value)}
        placeholder="List name"
        aria-label="New list name"
        className="w-40 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-sm outline-none focus:border-emerald-500"
      />
      <button type="submit" className="on-accent rounded-lg bg-emerald-600 px-3 py-1.5 text-sm">
        Create
      </button>
    </form>
  );
}

function ListHeader({
  list,
  canDelete,
  onRename,
  onDelete,
}: {
  list: Watchlist;
  canDelete: boolean;
  onRename: (name: string) => void;
  onDelete: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(list.name);
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      {editing ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) onRename(name.trim());
            setEditing(false);
          }}
        >
          <input
            autoFocus
            value={name}
            maxLength={40}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => setEditing(false)}
            aria-label="Watchlist name"
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 text-base font-semibold outline-none focus:border-emerald-500"
          />
        </form>
      ) : (
        <button
          onClick={() => {
            setName(list.name);
            setEditing(true);
          }}
          className="text-base font-semibold hover:text-emerald-300"
          title="Rename"
        >
          {list.name} <span className="text-xs font-normal text-zinc-500">✎</span>
        </button>
      )}
      {canDelete &&
        (confirm ? (
          <span className="flex items-center gap-2 text-xs">
            Delete this list?
            <button onClick={onDelete} className="on-accent rounded bg-red-600 px-2 py-1">
              Delete
            </button>
            <button onClick={() => setConfirm(false)} className="text-zinc-400">
              Cancel
            </button>
          </span>
        ) : (
          <button onClick={() => setConfirm(true)} className="text-xs text-zinc-500 hover:text-red-400">
            Delete list
          </button>
        ))}
    </div>
  );
}

function AddSymbol({
  onAdd,
  disabled,
  existing,
}: {
  onAdd: (symbol: string) => void;
  disabled: boolean;
  existing: string[];
}) {
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 150);
    return () => clearTimeout(t);
  }, [text]);
  const results = useQuery({
    queryKey: ["search", q],
    queryFn: () => endpoints.search(q),
    enabled: q.length > 0,
    staleTime: 5 * 60_000,
  });
  const options = (results.data ?? []).filter((r) => !existing.includes(r.symbol)).slice(0, 6);
  return (
    <div className="relative mt-3">
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        disabled={disabled}
        placeholder={disabled ? "List is full (50)" : "Add a stock or index…"}
        aria-label="Add symbol"
        className="w-full rounded-lg border border-zinc-800 bg-zinc-900/60 px-3 py-2 text-sm outline-none focus:border-emerald-500"
      />
      <AnimatePresence>
        {text && options.length > 0 && (
          <motion.ul
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="absolute inset-x-0 top-full z-10 mt-1 rounded-xl border border-zinc-800 bg-zinc-900 p-1 shadow-xl"
          >
            {options.map((o) => (
              <li key={o.symbol}>
                <button
                  onClick={() => {
                    onAdd(o.symbol);
                    setText("");
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-zinc-800"
                >
                  <span className="font-medium">{o.symbol}</span>
                  <span className="truncate text-xs text-zinc-500">{o.name}</span>
                  <span className="ml-auto text-emerald-400">+ Add</span>
                </button>
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}

function Rows({
  list,
  onRemove,
  onMove,
}: {
  list: Watchlist;
  onRemove: (symbol: string) => void;
  onMove: (from: number, to: number) => void;
}) {
  const quotes = useQuotes(list.symbols, 3000, list.symbols.length > 0);
  const bySym = new Map((quotes.data?.quotes ?? []).map((q) => [q.symbol, q]));
  if (list.symbols.length === 0)
    return (
      <div className="py-10 text-center text-sm text-zinc-500">
        <p className="text-3xl">☆</p>
        <p className="mt-2">No stocks yet. Add one above, or tap the star on any stock page.</p>
      </div>
    );
  return (
    <ul className="mt-3 divide-y divide-zinc-900">
      <AnimatePresence initial={false}>
        {list.symbols.map((sym, i) => {
          const q = bySym.get(sym);
          return (
            <motion.li
              key={sym}
              layout
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              className="flex items-center gap-2 py-2.5"
            >
              <div className="flex flex-col">
                <button
                  onClick={() => onMove(i, i - 1)}
                  disabled={i === 0}
                  aria-label={`Move ${sym} up`}
                  className="px-1 text-[10px] leading-none text-zinc-600 hover:text-zinc-200 disabled:opacity-20"
                >
                  ▲
                </button>
                <button
                  onClick={() => onMove(i, i + 1)}
                  disabled={i === list.symbols.length - 1}
                  aria-label={`Move ${sym} down`}
                  className="px-1 text-[10px] leading-none text-zinc-600 hover:text-zinc-200 disabled:opacity-20"
                >
                  ▼
                </button>
              </div>
              <Link href={q ? hrefFor(q) : `/stock/${sym}`} className="flex min-w-0 flex-1 items-center gap-3">
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{sym}</span>
                  <span className="block truncate text-xs text-zinc-500">{q?.name ?? ""}</span>
                </span>
                <span className="text-right">
                  {q ? (
                    <>
                      <span className="block text-sm">
                        <LivePrice value={q.ltp} />
                      </span>
                      <Change pct={q.change_pct} className="block text-xs" />
                    </>
                  ) : quotes.isLoading ? (
                    <Skeleton className="h-8 w-20" />
                  ) : (
                    <span className="text-xs text-zinc-600">—</span>
                  )}
                </span>
              </Link>
              {(!q || q.kind === "EQ") && <TradeButtons symbol={sym} name={q?.name} size="sm" className="opacity-80 hover:opacity-100" />}
              <button
                onClick={() => onRemove(sym)}
                aria-label={`Remove ${sym}`}
                className="grid h-8 w-8 place-items-center rounded-lg text-zinc-600 hover:bg-zinc-900 hover:text-red-400"
              >
                ✕
              </button>
            </motion.li>
          );
        })}
      </AnimatePresence>
      {quotes.data && (
        <li className="pt-2 text-right text-[10px] text-zinc-600">Updated {quotes.data.time_ist.slice(11, 19)} IST</li>
      )}
    </ul>
  );
}
