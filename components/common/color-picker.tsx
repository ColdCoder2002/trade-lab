"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { parseColor, toCss, toHex, type Rgba } from "@/lib/color";

type LineName = "solid" | "dashed" | "dotted";

const BASE = ["#f23645", "#ff9800", "#ffeb3b", "#4caf50", "#089981", "#00bcd4", "#2962ff", "#673ab7", "#9c27b0", "#e91e63"];
const GRAYS = ["#ffffff", "#d1d4dc", "#b2b5be", "#9598a1", "#787b86", "#5d606b", "#434651", "#2a2e39", "#131722", "#000000"];

function mix(a: string, b: string, t: number): string {
  const x = parseColor(a);
  const y = parseColor(b);
  return toHex({ r: x.r + (y.r - x.r) * t, g: x.g + (y.g - x.g) * t, b: x.b + (y.b - x.b) * t, a: 1 });
}

/** TradingView-like grid: greys, base hues, then lighter and darker rows. */
export const PALETTE: string[][] = [
  GRAYS,
  BASE,
  BASE.map((c) => mix(c, "#ffffff", 0.75)),
  BASE.map((c) => mix(c, "#ffffff", 0.55)),
  BASE.map((c) => mix(c, "#ffffff", 0.35)),
  BASE.map((c) => mix(c, "#ffffff", 0.15)),
  BASE.map((c) => mix(c, "#000000", 0.25)),
  BASE.map((c) => mix(c, "#000000", 0.45)),
];

const DASH: Record<LineName, string> = { solid: "", dashed: "6 4", dotted: "1.5 3" };

/** Swatch button + popover (palette, custom colour, opacity, optional thickness and line style). */
export function ColorPicker({
  label,
  value,
  onChange,
  width,
  onWidth,
  line,
  onLine,
  compact = false,
}: {
  label: string;
  value: string;
  onChange: (c: string) => void;
  width?: number;
  onWidth?: (w: number) => void;
  line?: LineName;
  onLine?: (l: LineName) => void;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const custom = useRef<HTMLInputElement>(null);
  const c = parseColor(value);
  const set = (next: Partial<Rgba>) => onChange(toCss({ ...c, ...next }));

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!btn.current?.contains(t) && !pop.current?.contains(t)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", close);
    window.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", esc, true);
    };
  }, [open]);

  // Place the popover next to the button, inside the viewport (it lives in a portal so
  // scrolling dialogs don't clip it).
  useLayoutEffect(() => {
    if (!open || !btn.current || !pop.current) return;
    const b = btn.current.getBoundingClientRect();
    const w = pop.current.offsetWidth;
    const h = pop.current.offsetHeight;
    const left = Math.min(Math.max(8, b.left), window.innerWidth - w - 8);
    const below = b.bottom + 6;
    const top = below + h > window.innerHeight - 8 ? Math.max(8, b.top - h - 6) : below;
    setPos({ left, top });
  }, [open]);

  return (
    <>
      <button
        ref={btn}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={`${label} colour`}
        aria-expanded={open}
        className={`flex shrink-0 items-center justify-center gap-2 rounded-md border border-zinc-700 ${compact ? "h-7 min-w-7" : "h-8 min-w-8"} ${onLine && !compact ? "px-2" : ""}`}
      >
        <span className="grid place-items-center rounded-sm bg-[conic-gradient(#8884_25%,transparent_0_50%,#8884_0_75%,transparent_0)] bg-[length:6px_6px]">
          <span className={`${compact ? "h-4 w-4" : "h-5 w-5"} block rounded-sm`} style={{ background: value }} />
        </span>
        {onLine && !compact && (
          <svg width="40" height="6" aria-hidden>
            <line x1="1" y1="3" x2="39" y2="3" stroke={value} strokeWidth={width ?? 1} strokeDasharray={DASH[line ?? "solid"]} strokeLinecap="round" />
          </svg>
        )}
      </button>
      {open &&
        createPortal(
          <div
            ref={pop}
            role="dialog"
            aria-label={`${label} colour picker`}
            onMouseDown={(e) => e.stopPropagation()}
            style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999 }}
            className="fixed z-[200] w-[268px] rounded-xl border border-zinc-800 bg-zinc-950 p-3 text-zinc-100 shadow-2xl"
          >
            <div className="space-y-1.5">
              {PALETTE.map((row, r) => (
                <div key={r} className={`grid grid-cols-10 gap-1 ${r === 2 ? "pt-1.5" : ""}`}>
                  {row.map((p) => (
                    <button
                      key={p}
                      type="button"
                      aria-label={p}
                      onClick={() => set({ ...parseColor(p), a: c.a })}
                      className={`h-[22px] w-[22px] rounded-[4px] border ${toHex(c) === p ? "ring-2 ring-sky-500 ring-offset-1 ring-offset-zinc-950" : "border-zinc-700/60"}`}
                      style={{ background: p }}
                    />
                  ))}
                </div>
              ))}
            </div>
            <div className="mt-3 border-t border-zinc-800 pt-2">
              <button type="button" onClick={() => custom.current?.click()} aria-label="Custom colour" className="grid h-7 w-7 place-items-center rounded-md text-xl text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100">
                +
              </button>
              <input ref={custom} type="color" value={toHex(c)} onChange={(e) => set({ ...parseColor(e.target.value), a: c.a })} className="sr-only" tabIndex={-1} aria-hidden />
            </div>
            <p className="mt-2 text-xs text-zinc-400">Opacity</p>
            <div className="mt-1 flex items-center gap-3">
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(c.a * 100)}
                onChange={(e) => set({ a: Number(e.target.value) / 100 })}
                aria-label="Opacity"
                className="h-1.5 flex-1 accent-zinc-100"
                style={{ background: `linear-gradient(to right, transparent, ${toHex(c)})` }}
              />
              <input
                type="number"
                min={0}
                max={100}
                value={Math.round(c.a * 100)}
                onChange={(e) => set({ a: Math.min(100, Math.max(0, Number(e.target.value))) / 100 })}
                aria-label="Opacity percent"
                className="h-8 w-16 rounded-md border border-zinc-700 bg-transparent px-2 text-right text-sm tabular-nums"
              />
              <span className="-ml-2 text-sm text-zinc-400">%</span>
            </div>
            {onWidth && (
              <>
                <p className="mt-3 text-xs text-zinc-400">Thickness</p>
                <div className="mt-1 grid grid-cols-4 overflow-hidden rounded-md border border-zinc-700">
                  {[1, 2, 3, 4].map((w) => (
                    <button
                      key={w}
                      type="button"
                      aria-label={`${w}px`}
                      aria-pressed={width === w}
                      onClick={() => onWidth(w)}
                      className={`grid h-9 place-items-center border-l border-zinc-700 first:border-l-0 ${width === w ? "bg-zinc-700" : "hover:bg-zinc-900"}`}
                    >
                      <span className="w-8 rounded-full bg-current" style={{ height: w }} />
                    </button>
                  ))}
                </div>
              </>
            )}
            {onLine && (
              <>
                <p className="mt-3 text-xs text-zinc-400">Line style</p>
                <div className="mt-1 grid grid-cols-3 overflow-hidden rounded-md border border-zinc-700">
                  {(["solid", "dashed", "dotted"] as LineName[]).map((l) => (
                    <button
                      key={l}
                      type="button"
                      aria-label={l}
                      aria-pressed={line === l}
                      onClick={() => onLine(l)}
                      className={`grid h-9 place-items-center border-l border-zinc-700 first:border-l-0 ${line === l ? "bg-zinc-700" : "hover:bg-zinc-900"}`}
                    >
                      <svg width="40" height="4">
                        <line x1="1" y1="2" x2="39" y2="2" stroke="currentColor" strokeWidth="2" strokeDasharray={DASH[l]} strokeLinecap="round" />
                      </svg>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}
