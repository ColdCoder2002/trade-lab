"use client";

/** Small parts of Journal → Candlestick: a number that counts to its value, the approach
 * dropdown (A1 / A2 / B1 / B2 with what each means), and rupee / percent text. */

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";

import { APPROACH_COLOR } from "@/lib/patterns/approach";
import type { ApproachCode, ApproachInfo } from "@/lib/patterns/types";

export const inr = (v: number | null | undefined, sign = true) => {
  if (v === null || v === undefined) return "—";
  const s = `₹${Math.round(Math.abs(v)).toLocaleString("en-IN")}`;
  return sign ? `${v > 0 ? "+" : v < 0 ? "−" : ""}${s}` : s;
};
export const pc = (v: number | null | undefined, digits = 1) => (v === null || v === undefined ? "—" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(digits)}%`);
export const price = (v: number | null | undefined) => (v === null || v === undefined ? "—" : v.toLocaleString("en-IN", { maximumFractionDigits: 2 }));
export const tone = (v: number | null | undefined) => (v === null || v === undefined ? "text-zinc-300" : v > 0 ? "text-emerald-400" : v < 0 ? "text-rose-400" : "text-zinc-300");
export const shortDay = (d: string | null | undefined) => (d ? new Date(`${d}T00:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" }) : "—");

/** Counts from the last shown value to `value` (no animation when the user prefers less motion). */
export function CountUp({ value, format, className = "" }: { value: number; format: (v: number) => string; className?: string }) {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    if (reduce) {
      from.current = value;
      return;
    }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / 700);
      const v = a + (value - a) * (1 - Math.pow(1 - k, 3));
      setShown(v);
      if (k < 1) raf = requestAnimationFrame(step);
      else from.current = value;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, reduce]);
  return <span className={`tabular-nums ${className}`}>{format(reduce ? value : shown)}</span>;
}

export function CodeBadge({ code, size = 40 }: { code: ApproachCode; size?: number }) {
  return (
    <span className="grid shrink-0 place-items-center rounded-xl font-extrabold text-zinc-950 transition-colors" style={{ width: size, height: size, background: APPROACH_COLOR[code], fontSize: size * 0.38 }}>
      {code}
    </span>
  );
}

export function ApproachPicker({ approaches, value, onChange, perTrade }: { approaches: ApproachInfo[]; value: ApproachCode; onChange: (c: ApproachCode) => void; perTrade: Partial<Record<ApproachCode, number | null>> }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const a = approaches.find((x) => x.code === value);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  const color = APPROACH_COLOR[value];
  return (
    <div ref={box} className="relative z-20">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Approach ${value}: change`}
        onClick={() => setOpen(!open)}
        className="flex min-h-[68px] w-full items-center justify-between gap-3 rounded-2xl border border-zinc-700 border-l-4 bg-zinc-900 px-4 py-3 text-left transition-colors hover:border-zinc-500"
        style={{ borderLeftColor: color, backgroundImage: `linear-gradient(90deg, ${color}1f, transparent 70%)` }}
      >
        <span className="flex min-w-0 items-center gap-3">
          <CodeBadge code={value} />
          <span className="min-w-0">
            <span className="font-semibold">{a?.name}</span>
            {a?.alerts && <span className="ml-2 rounded-full border border-cyan-700 bg-cyan-500/10 px-2 py-px text-[11px] text-cyan-200">Telegram alerts</span>}
            <span className="block text-[13px] text-zinc-400">{a?.how}</span>
          </span>
        </span>
        <motion.span animate={{ rotate: open ? 180 : 0 }} className="text-zinc-500" aria-hidden="true">
          ▾
        </motion.span>
      </button>
      <AnimatePresence>
        {open && (
          <motion.ul
            role="listbox"
            aria-label="Approach"
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: 0.16 }}
            className="absolute inset-x-0 top-[calc(100%+6px)] rounded-2xl border border-zinc-700 bg-zinc-900 p-1.5 shadow-2xl"
          >
            {approaches.map((x) => (
              <li key={x.code}>
                <button
                  type="button"
                  role="option"
                  aria-selected={x.code === value}
                  onClick={() => {
                    onChange(x.code);
                    setOpen(false);
                  }}
                  className={`flex min-h-14 w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-zinc-800 ${x.code === value ? "bg-zinc-800" : ""}`}
                >
                  <CodeBadge code={x.code} size={34} />
                  <span className="min-w-0 flex-1">
                    <span className="font-semibold">{x.name}</span>
                    {x.alerts && <span className="ml-2 rounded-full border border-cyan-700 bg-cyan-500/10 px-2 py-px text-[11px] text-cyan-200">Telegram alerts</span>}
                    <span className="block text-[13px] text-zinc-400">{x.how}</span>
                  </span>
                  <span className={`whitespace-nowrap text-right text-[13px] ${tone(perTrade[x.code])}`}>
                    {pc(perTrade[x.code] ?? null)}
                    <span className="block text-[11px] text-zinc-500">per trade</span>
                  </span>
                </button>
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}
