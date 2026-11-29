"use client";

/** A short label that explains itself: hover on a computer, tap on a phone. The note is drawn
 * at the page level so lists that scroll or clip never cut it. */

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

const WIDTH = 260;

export function StatusTip({ label, title, tip, className = "", aria }: { label: ReactNode; title: ReactNode; tip: string; className?: string; aria: string }) {
  const btn = useRef<HTMLButtonElement>(null);
  const touch = useRef(false); // the last press was a finger: a second tap closes
  const [at, setAt] = useState<{ top: number; left: number; above: boolean } | null>(null);

  const show = () => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const left = Math.min(Math.max(8, r.right - WIDTH), window.innerWidth - WIDTH - 8);
    const above = r.top > 170;
    setAt({ top: above ? r.top - 8 : r.bottom + 8, left, above });
  };
  const hide = () => setAt(null);

  useEffect(() => {
    if (!at) return;
    const opened = performance.now();
    const close = (e: Event) => {
      if (e.type === "pointerdown" && btn.current?.contains(e.target as Node)) return;
      if (e.type !== "pointerdown" && performance.now() - opened < 400) return; // the tap's own scroll into view
      setAt(null);
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [at]);

  return (
    <>
      <button
        ref={btn}
        type="button"
        aria-label={aria}
        aria-expanded={!!at}
        onPointerDown={(e) => {
          touch.current = e.pointerType !== "mouse";
        }}
        onPointerEnter={(e) => e.pointerType === "mouse" && show()}
        onPointerLeave={(e) => e.pointerType === "mouse" && hide()}
        onBlur={hide}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (at && touch.current) hide();
          else show(); // with a mouse the hover already opened it: a click keeps it open
        }}
        className={`pointer-events-auto relative cursor-help whitespace-nowrap tabular-nums decoration-dotted underline-offset-[3px] outline-none hover:underline focus-visible:underline ${className}`}
      >
        {label}
      </button>
      {at &&
        createPortal(
          <div
            role="tooltip"
            style={{ top: at.top, left: at.left, width: WIDTH, transform: at.above ? "translateY(-100%)" : undefined }}
            className="pointer-events-none fixed z-100 rounded-xl border border-zinc-700 bg-zinc-900/95 px-3 py-2 text-xs leading-relaxed text-zinc-200 shadow-2xl backdrop-blur"
          >
            <p className="mb-0.5 font-semibold">{title}</p>
            {tip}
          </div>,
          document.body,
        )}
    </>
  );
}
