"use client";

import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

import { endpoints, hrefFor, type Instrument } from "@/lib/api";
import { useSession } from "@/components/auth/session";

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function SearchButton({ onOpen }: { onOpen: () => void }) {
  return (
    <button
      onClick={onOpen}
      aria-label="Search stocks"
      className="flex h-9 items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900/60 px-3 text-sm text-zinc-500 transition-colors hover:border-zinc-700 hover:text-zinc-300"
    >
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2">
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" strokeLinecap="round" />
      </svg>
      <span className="hidden whitespace-nowrap xl:inline">Search…</span>
      <kbd className="hidden whitespace-nowrap rounded border border-zinc-700 px-1.5 text-[10px] text-zinc-500 xl:inline">
        Ctrl K
      </kbd>
    </button>
  );
}

export function SearchPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const query = useDebounced(text.trim(), 150);
  const { data = [], isFetching } = useQuery({
    queryKey: ["search", query],
    queryFn: () => endpoints.search(query),
    enabled: open && query.length > 0,
    staleTime: 5 * 60_000,
  });

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => input.current?.focus(), 30);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  function go(item: Instrument) {
    onClose();
    setText("");
    router.push(hrefFor(item));
  }

  function onKey(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, data.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter" && data[active]) {
      go(data[active]);
    }
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[70] flex items-start justify-center bg-black/60 px-4 pt-[12vh] backdrop-blur-sm"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={(e) => e.target === e.currentTarget && onClose()}
        >
          <motion.div
            role="dialog"
            aria-label="Search"
            initial={{ y: -16, scale: 0.98 }}
            animate={{ y: 0, scale: 1 }}
            exit={{ y: -16, scale: 0.98 }}
            className="w-full max-w-xl overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl"
          >
            <div className="flex items-center gap-3 border-b border-zinc-800 px-4">
              <svg viewBox="0 0 24 24" className="h-5 w-5 text-zinc-500" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" strokeLinecap="round" />
              </svg>
              <input
                ref={input}
                autoFocus
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  setActive(0);
                }}
                onKeyDown={onKey}
                placeholder="Search RELIANCE, Nifty Bank, Tata…"
                aria-label="Search query"
                className="h-14 flex-1 bg-transparent text-base outline-none placeholder:text-zinc-600"
              />
              {isFetching && (
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-zinc-700 border-t-emerald-400" />
              )}
            </div>
            <ul className="max-h-[50vh] overflow-y-auto py-2" role="listbox">
              {query && data.length === 0 && !isFetching && (
                <li className="px-4 py-6 text-center text-sm text-zinc-500">No match for “{query}”</li>
              )}
              {!query && (
                <li className="px-4 py-6 text-center text-sm text-zinc-500">
                  Type a stock symbol, company or index name
                </li>
              )}
              {data.map((item, i) => (
                <li
                  key={item.symbol}
                  role="option"
                  aria-selected={i === active}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => go(item)}
                  className={`mx-2 flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 ${
                    i === active ? "bg-zinc-800/80" : ""
                  }`}
                >
                  <span
                    className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg text-xs font-semibold ${
                      item.kind === "INDEX"
                        ? "bg-sky-500/15 text-sky-300"
                        : "bg-emerald-500/15 text-emerald-300"
                    }`}
                  >
                    {item.symbol.slice(0, 2)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{item.symbol}</span>
                    <span className="block truncate text-xs text-zinc-500">{item.name}</span>
                  </span>
                  <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] uppercase text-zinc-400">
                    {item.kind === "INDEX" ? "Index" : "NSE"}
                  </span>
                </li>
              ))}
            </ul>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Opens the palette on Ctrl+K / Cmd+K or "/". */
export function useSearchHotkey(open: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement | null)?.closest("input, textarea");
      if ((e.key?.toLowerCase() === "k" && (e.ctrlKey || e.metaKey)) || (e.key === "/" && !typing)) {
        e.preventDefault();
        open();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
}

const SearchContext = createContext<{ open: () => void }>({ open: () => {} });

/** One palette for the whole app; anything can open it with useSearch().open(). */
export function SearchProvider({ children }: { children: React.ReactNode }) {
  const { state } = useSession();
  const [isOpen, setOpen] = useState(false);
  const open = useCallback(() => setOpen(true), []);
  const close = useCallback(() => setOpen(false), []);
  useSearchHotkey(state.kind === "user" ? open : noop);
  return (
    <SearchContext.Provider value={{ open }}>
      {children}
      <SearchPalette open={isOpen} onClose={close} />
    </SearchContext.Provider>
  );
}

const noop = () => {};

export function useSearch() {
  return useContext(SearchContext);
}
