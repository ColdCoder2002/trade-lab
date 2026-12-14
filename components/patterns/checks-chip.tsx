"use client";

/** "N/7" after a pattern: how many of the 7 confirmations back it. Click for the checks with
 * their values. Without checks (forming today, or found before checks existed) it shows "–/7"
 * and explains why. The panel is drawn at the page level so scrolling lists never clip it. */

import { useEffect, useRef, useState, type MouseEvent } from "react";
import { createPortal } from "react-dom";

import { StatusTip } from "@/components/patterns/status-tip";
import { checkGroups, DEFAULT_LIMITS, tone, verdict, word, type Tone } from "@/lib/patterns/confirm";
import type { CheckLimits, Checks, PatternSide } from "@/lib/patterns/types";

const WIDTH = 312;
const TALL = 360;

const CHIP: Record<Tone, string> = {
  hi: "border-emerald-500/45 text-emerald-400",
  mid: "border-amber-400/40 text-amber-300",
  lo: "border-zinc-700 text-zinc-400",
};
const SEG = (ok: boolean | null) => (ok === null ? "bg-zinc-700" : ok ? "bg-emerald-500" : "bg-rose-500/70");
const MARK = (ok: boolean | null) => (ok === null ? <span className="text-zinc-500">–</span> : ok ? <span className="text-emerald-400">✓</span> : <span className="text-rose-400">✗</span>);

export function ChecksChip({ checks, side, name, formed, brokeOut, live, limits = DEFAULT_LIMITS }: { checks?: Checks | null; side: PatternSide; name: string; formed: string; brokeOut?: string; live?: boolean; limits?: CheckLimits }) {
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ top: number; left: number; above: boolean } | null>(null);

  useEffect(() => {
    if (!at) return;
    const opened = performance.now();
    const close = (e: Event) => {
      const t = e.target as Node;
      if (e.type === "pointerdown" && (btn.current?.contains(t) || panel.current?.contains(t))) return;
      if (e.type === "scroll" && panel.current?.contains(t)) return;
      if (e.type !== "pointerdown" && performance.now() - opened < 400) return; // the tap's own scroll into view
      setAt(null);
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && setAt(null);
    window.addEventListener("pointerdown", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("keydown", key);
    };
  }, [at]);

  if (!checks)
    return (
      <StatusTip
        aria="Confirmations: not checked yet"
        title="Confirmations"
        tip={live ? "Checked after the 3:30 PM close, when the day's volume and delivery are final." : "Not checked: this pattern was found before confirmations were added."}
        label="–/7"
        className="tap rounded-full border border-dashed border-zinc-700 px-1.5 py-px text-[10.5px] font-semibold text-zinc-500 hover:no-underline"
      />
    );

  const n = checks.n;
  const t = tone(n);
  const groups = checkGroups(checks, side, limits);
  const toggle = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (at) return setAt(null);
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const left = Math.min(Math.max(8, r.right - WIDTH), window.innerWidth - WIDTH - 8);
    const above = r.bottom + TALL > window.innerHeight && r.top > TALL;
    setAt({ top: above ? r.top - 6 : r.bottom + 6, left, above });
  };

  return (
    <>
      <button
        ref={btn}
        type="button"
        aria-label={`${word(n)}: ${n} of 7 confirmations for ${name}`}
        aria-expanded={!!at}
        onClick={toggle}
        className={`tap pointer-events-auto relative whitespace-nowrap rounded-full border bg-zinc-950 px-1.5 py-px text-[10.5px] font-semibold tabular-nums hover:bg-zinc-900 ${CHIP[t]}`}
      >
        {n}/7
      </button>
      {at &&
        createPortal(
          <div
            ref={panel}
            role="dialog"
            aria-label={`${name}: confirmations`}
            style={{ top: at.top, left: at.left, width: WIDTH, maxWidth: "calc(100vw - 16px)", transform: at.above ? "translateY(-100%)" : undefined }}
            className="fixed z-100 grid gap-1 rounded-xl border border-zinc-700 bg-zinc-900/95 px-3 py-2.5 text-xs text-zinc-200 shadow-2xl backdrop-blur"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[13px] font-semibold">{name}</span>
              <span className={`shrink-0 whitespace-nowrap rounded-full border px-2 py-px text-[11px] ${CHIP[t]}`}>
                {word(n)} · {n}/7
              </span>
            </div>
            <span className="text-[11px] text-zinc-500">Checked at the {formed} close</span>
            <span className="my-0.5 grid grid-cols-7 gap-[3px]" aria-hidden>
              {checks.ok.map((ok, i) => (
                <i key={i} className={`h-[5px] rounded-sm ${SEG(ok ?? null)}`} />
              ))}
            </span>
            <p className="rounded-lg bg-zinc-950/70 px-2.5 py-1.5 text-[11.5px] leading-snug">{verdict(checks, side)}</p>
            {groups.map((g) => (
              <div key={g.title}>
                <p className="mt-1 text-[9.5px] uppercase tracking-[0.08em] text-zinc-500">{g.title}</p>
                {g.rows.map((row) => (
                  <div key={row.name} className="grid grid-cols-[12px_78px_minmax(0,1fr)_auto] items-baseline gap-x-1.5 py-px">
                    {MARK(row.ok)}
                    <span className="font-medium">{row.name}</span>
                    <span className={`tabular-nums ${row.ok === false ? "text-rose-300" : row.ok === null ? "text-zinc-500" : "text-zinc-100"}`}>{row.value}</span>
                    <span className="text-[10.5px] tabular-nums text-zinc-500">need {row.need}</span>
                  </div>
                ))}
              </div>
            ))}
            {brokeOut && <p className="mt-1 rounded-lg bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-300">↗ Broke out {brokeOut}</p>}
          </div>,
          document.body,
        )}
    </>
  );
}
