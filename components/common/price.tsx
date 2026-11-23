"use client";

import { useEffect, useRef, useState } from "react";

import { money } from "@/lib/format";

export function changeClass(value: string | number): string {
  const n = Number(value);
  if (n > 0) return "text-emerald-400";
  if (n < 0) return "text-red-400";
  return "text-zinc-400";
}

/** "+12.30 (+0.85%)" coloured by direction. */
export function Change({
  change,
  pct,
  className = "",
}: {
  change?: string;
  pct: string;
  className?: string;
}) {
  const n = Number(pct);
  const arrow = n > 0 ? "▲" : n < 0 ? "▼" : "";
  return (
    <span className={`tabular-nums ${changeClass(pct)} ${className}`}>
      {arrow && <span className="mr-0.5 text-[0.7em]">{arrow}</span>}
      {change !== undefined && `${Number(change) >= 0 ? "+" : ""}${money(change)} `}
      ({n >= 0 ? "+" : ""}
      {n.toFixed(2)}%)
    </span>
  );
}

/** Price that briefly flashes green/red when it ticks. */
export function LivePrice({ value, className = "" }: { value: string; className?: string }) {
  const prev = useRef(value);
  const [flash, setFlash] = useState<"up" | "down" | null>(null);
  useEffect(() => {
    if (value === prev.current) return;
    const dir = Number(value) > Number(prev.current) ? "up" : "down";
    prev.current = value;
    const raf = requestAnimationFrame(() => setFlash(dir));
    const t = setTimeout(() => setFlash(null), 700);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(t);
    };
  }, [value]);
  const bg =
    flash === "up" ? "bg-emerald-500/20" : flash === "down" ? "bg-red-500/20" : "bg-transparent";
  return (
    <span className={`rounded px-1 tabular-nums transition-colors duration-500 ${bg} ${className}`}>
      {money(value)}
    </span>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-lg bg-zinc-800/60 ${className}`} />;
}
