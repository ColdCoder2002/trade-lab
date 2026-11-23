"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";

import { endpoints, type Watchlist } from "../lib/api";

/** Star button: add/remove this symbol in any of the user's watchlists. */
export function WatchButton({ symbol }: { symbol: string }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const { data: lists = [], isSuccess } = useQuery({ queryKey: ["watchlists"], queryFn: endpoints.watchlists });
  const saved = lists.some((l) => l.symbols.includes(symbol));

  const toggle = useMutation({
    mutationFn: (l: Watchlist) =>
      l.symbols.includes(symbol) ? endpoints.removeFromWatchlist(l.id, symbol) : endpoints.addToWatchlist(l.id, symbol),
    onSuccess: (updated) =>
      qc.setQueryData<Watchlist[]>(["watchlists"], (old = []) => old.map((l) => (l.id === updated.id ? updated : l))),
  });

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  function click() {
    if (lists.length === 1) toggle.mutate(lists[0]);
    else setOpen((o) => !o);
  }

  return (
    <div ref={box} className="relative">
      <motion.button
        whileTap={{ scale: 0.85 }}
        onClick={click}
        disabled={!isSuccess || toggle.isPending}
        aria-label={saved ? "In watchlist" : "Add to watchlist"}
        aria-pressed={saved}
        title={saved ? "In watchlist" : "Add to watchlist"}
        className={`grid h-9 w-9 place-items-center rounded-lg border transition-colors ${
          saved ? "border-amber-500/50 bg-amber-500/10 text-amber-400" : "border-zinc-700 text-zinc-400 hover:text-zinc-100"
        } disabled:opacity-50`}
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill={saved ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
          <path d="M12 17.3l-6.2 3.7 1.6-7L2 9.2l7.1-.6L12 2l2.9 6.6 7.1.6-5.4 4.8 1.6 7z" />
        </svg>
      </motion.button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            className="absolute right-0 top-full z-20 mt-1 w-52 rounded-xl border border-zinc-800 bg-zinc-900 p-1 shadow-xl"
          >
            {lists.map((l) => (
              <label key={l.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-zinc-800">
                <input type="checkbox" checked={l.symbols.includes(symbol)} onChange={() => toggle.mutate(l)} className="accent-amber-500" />
                <span className="truncate">{l.name}</span>
                <span className="ml-auto text-xs text-zinc-500">{l.symbols.length}</span>
              </label>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
      {toggle.error && <p className="absolute right-0 top-full mt-1 w-48 text-right text-xs text-red-400">{(toggle.error as Error).message}</p>}
    </div>
  );
}
