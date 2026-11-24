"use client";

import { AnimatePresence, motion } from "motion/react";
import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";

type Tone = "good" | "bad" | "info";
type Toast = { id: number; title: string; body?: string; tone: Tone };
type Push = (t: Omit<Toast, "id">) => void;

const Ctx = createContext<Push>(() => {});

export function useToast(): Push {
  return useContext(Ctx);
}

const TONE: Record<Tone, string> = {
  good: "border-emerald-500/40 bg-emerald-500/10",
  bad: "border-red-500/40 bg-red-500/10",
  info: "border-zinc-700 bg-zinc-900",
};

/** Small notices in the corner (fills, rejections); each fades after 5 seconds. */
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const next = useRef(1);
  const push = useCallback<Push>((t) => {
    const id = next.current++;
    setItems((xs) => [...xs.slice(-3), { ...t, id }]);
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), 5000);
  }, []);
  const value = useMemo(() => push, [push]);
  return (
    <Ctx.Provider value={value}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-20 z-[95] flex flex-col items-center gap-2 px-4 md:bottom-6 md:items-end">
        <AnimatePresence>
          {items.map((t) => (
            <motion.div
              key={t.id}
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, x: 40 }}
              className={`pointer-events-auto w-full max-w-sm rounded-xl border px-4 py-3 shadow-xl backdrop-blur ${TONE[t.tone]}`}
            >
              <p className="text-sm font-medium">{t.title}</p>
              {t.body && <p className="mt-0.5 text-xs text-zinc-400">{t.body}</p>}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </Ctx.Provider>
  );
}
