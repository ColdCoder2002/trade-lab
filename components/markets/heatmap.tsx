"use client";

import { motion } from "motion/react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import { money } from "@/lib/format";
import { groupedTreemap } from "@/lib/treemap";

export type HeatCell = {
  symbol: string;
  name: string;
  industry: string;
  ltp: string;
  change_pct: string;
  weight: number;
  approx: boolean;
};

// Light -> dark as the move gets bigger (0% .. 3%+), like Groww / TradingView heatmaps.
const RED = { light: [252, 165, 165], dark: [127, 29, 29] }; // red-300 -> red-900
const GREEN = { light: [134, 239, 172], dark: [20, 83, 45] }; // green-300 -> green-900
const FLAT = "#52525b";
const FULL_AT = 3;

function mix(a: number[], b: number[], t: number): number[] {
  return a.map((x, i) => Math.round(x + (b[i] - x) * t));
}

function shade(pct: number): number[] | null {
  if (Math.abs(pct) < 0.05) return null;
  const t = Math.min(1, Math.abs(pct) / FULL_AT);
  const s = pct > 0 ? GREEN : RED;
  return mix(s.light, s.dark, t);
}

/** Tile colour: small moves light, big moves dark; flat is grey. */
export function heatColor(pct: number): string {
  const c = shade(pct);
  return c ? `rgb(${c[0]},${c[1]},${c[2]})` : FLAT;
}

/** Dark text on light tiles, white text on dark tiles. */
export function heatText(pct: number): string {
  const c = shade(pct);
  if (!c) return "#fff";
  const lum = (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255;
  return lum > 0.55 ? "#0b0b0d" : "#fff";
}

function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

const HEADER = 16;

/** Treemap heatmap: tile area = index weight, grouped by industry, colour = today's change. */
export function Heatmap({ cells, grouped = true }: { cells: HeatCell[]; grouped?: boolean }) {
  const [box, size] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<HeatCell | null>(null);
  // Where the tooltip sits: next to the pointer (or the focused tile), inside the box.
  const [at, setAt] = useState({ x: 0, y: 0 });
  const place = (x: number, y: number) => {
    const w = 230;
    const h = 76;
    const left = x + 14 + w > size.w ? Math.max(4, x - w - 14) : x + 14;
    const top = y + 14 + h > size.h ? Math.max(4, y - h - 14) : y + 14;
    setAt({ x: left, y: top });
  };
  const groups = useMemo(
    () =>
      size.w > 0
        ? groupedTreemap(
            cells.map((c) => ({ item: c, weight: c.weight, group: grouped ? c.industry || "Other" : "" })),
            { x: 0, y: 0, w: size.w, h: size.h },
            grouped ? HEADER : 0,
          )
        : [],
    [cells, size.w, size.h, grouped],
  );

  return (
    <div className="relative">
      <div
        ref={box}
        className="relative h-[480px] w-full overflow-hidden rounded-xl sm:h-[420px]"
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          place(e.clientX - r.left, e.clientY - r.top);
        }}
      >
        {groups.map((g) => (
          <div key={g.group || "all"}>
            {grouped && g.rect.h > HEADER * 3 && (
              <div
                className="absolute truncate px-1 text-[10px] font-medium uppercase leading-4 tracking-wide text-zinc-400"
                style={{ left: g.rect.x, top: g.rect.y, width: g.rect.w, height: HEADER }}
              >
                {g.group}
              </div>
            )}
            {g.tiles.map((t) => {
              const c = t.item;
              const pct = Number(c.change_pct);
              const big = t.w > 90 && t.h > 60;
              const showSym = t.w > 34 && t.h > 20;
              const showPct = t.w > 44 && t.h > 36;
              const font = Math.max(10, Math.min(22, Math.sqrt(t.w * t.h) / 6));
              return (
                <Link
                  key={c.symbol}
                  href={`/stock/${c.symbol}`}
                  onMouseEnter={() => setHover(c)}
                  onFocus={() => {
                    setHover(c);
                    place(t.x + t.w / 2, t.y + t.h / 2);
                  }}
                  aria-label={`${c.symbol} ${pct.toFixed(2)}%`}
                  className="absolute flex flex-col items-center justify-center overflow-hidden text-center outline-none transition-[filter] hover:brightness-110 focus-visible:ring-2 focus-visible:ring-white"
                  style={{
                    left: t.x + 1,
                    top: t.y + 1,
                    width: Math.max(0, t.w - 2),
                    height: Math.max(0, t.h - 2),
                    background: heatColor(pct),
                    color: heatText(pct),
                    transition: "background-color 600ms ease",
                  }}
                >
                  {showSym && (
                    <span className="max-w-full truncate px-0.5 font-semibold leading-tight" style={{ fontSize: font }}>
                      {c.symbol}
                    </span>
                  )}
                  {showPct && (
                    <span className="tabular-nums leading-tight opacity-90" style={{ fontSize: Math.max(9, font * 0.7) }}>
                      {pct >= 0 ? "+" : ""}
                      {pct.toFixed(2)}%
                    </span>
                  )}
                  {big && (
                    <span className="tabular-nums leading-tight opacity-75" style={{ fontSize: Math.max(9, font * 0.55) }}>
                      ₹{money(c.ltp)}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        ))}
      </div>
      {hover && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          role="tooltip"
          data-symbol={hover.symbol}
          style={{ left: at.x, top: at.y }}
          className="pointer-events-none absolute z-10 w-max max-w-[230px] rounded-lg border border-zinc-700 bg-zinc-950/95 px-3 py-2 text-xs shadow-xl"
        >
          <p className="font-semibold">
            {hover.symbol} <span className="font-normal text-zinc-500">{hover.name}</span>
          </p>
          <p className="mt-0.5 tabular-nums">
            ₹{money(hover.ltp)}{" "}
            <span className={Number(hover.change_pct) >= 0 ? "text-emerald-400" : "text-red-400"}>
              {Number(hover.change_pct) >= 0 ? "+" : ""}
              {Number(hover.change_pct).toFixed(2)}%
            </span>
          </p>
          <p className="text-zinc-500">
            Weight {hover.weight.toFixed(2)}%{hover.approx ? " (approx)" : ""}
          </p>
        </motion.div>
      )}
      <div className="mt-2 flex items-center justify-center gap-1 text-[10px] text-zinc-500">
        <span>-3%</span>
        {[-3, -2, -1, -0.3, 0, 0.3, 1, 2, 3].map((p) => (
          <span key={p} className="h-2.5 w-6 rounded-sm" style={{ background: heatColor(p) }} />
        ))}
        <span>+3%</span>
      </div>
    </div>
  );
}
