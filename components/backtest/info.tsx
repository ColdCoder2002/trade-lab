"use client";

import { useEffect, useRef, useState } from "react";

import { GLOSSARY, type Term } from "@/lib/backtest/glossary";

const WIDTH = 272;

/** ⓘ button: tap or click to read what a setting or number means. */
export function Info({ term, label }: { term: Term; label?: string }) {
  const btn = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  function place(): { left: number; top: number } | null {
    const r = btn.current?.getBoundingClientRect();
    if (!r || r.bottom < 0 || r.top > window.innerHeight) return null;
    const left = Math.min(Math.max(8, r.left + r.width / 2 - WIDTH / 2), window.innerWidth - WIDTH - 8);
    const below = r.bottom + 6;
    const top = below + 160 > window.innerHeight ? Math.max(8, r.top - 166) : below;
    return { left, top };
  }

  useEffect(() => {
    if (!pos) return;
    const close = () => setPos(null);
    const follow = () => setPos(place()); // stays next to the button while the page scrolls
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    const onDown = (e: MouseEvent) => {
      if (!btn.current?.contains(e.target as Node)) close();
    };
    window.addEventListener("scroll", follow, true);
    window.addEventListener("resize", close);
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("scroll", follow, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onDown);
    };
  }, [pos]);

  function toggle(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    setPos(pos ? null : place());
  }

  return (
    <>
      <button
        ref={btn}
        type="button"
        onClick={toggle}
        aria-label={`What is ${label ?? term}?`}
        aria-expanded={!!pos}
        className="tap inline-grid h-4 w-4 [--tap-h:26px] shrink-0 place-items-center rounded-full border border-zinc-600 text-[10px] leading-none text-zinc-400 hover:border-emerald-500 hover:text-emerald-400"
      >
        i
      </button>
      {pos && (
        <span
          role="tooltip"
          style={{ left: pos.left, top: pos.top, width: WIDTH }}
          className="fixed z-[70] rounded-lg border border-zinc-700 bg-zinc-950 p-3 text-xs font-normal normal-case leading-relaxed tracking-normal text-zinc-300 shadow-2xl"
        >
          {GLOSSARY[term]}
        </span>
      )}
    </>
  );
}
