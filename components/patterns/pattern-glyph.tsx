"use client";

/** A pattern's textbook candles as a small SVG (the structure to look for on a chart). */

import { shapeBoxes } from "@/lib/patterns/view";

export function PatternGlyph({ shape, size = 56, label, className = "" }: { shape: number[][]; size?: number; label?: string; className?: string }) {
  const w = size * Math.max(1, Math.min(shape.length, 5) * 0.42 + 0.3);
  const h = size;
  const boxes = shapeBoxes(shape, w, h, 5);
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width={w} height={h} className={className} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {boxes.map((b, i) => {
        const color = b.up ? "#34d399" : "#fb7185";
        const cx = b.x + b.w / 2;
        return (
          <g key={i}>
            <line x1={cx} x2={cx} y1={b.wickTop} y2={b.wickBottom} stroke={color} strokeWidth={1.4} strokeLinecap="round" />
            <rect x={b.x} y={b.bodyTop} width={b.w} height={b.bodyH} rx={1.5} fill={b.up ? color : color} fillOpacity={b.up ? 0.9 : 0.95} />
          </g>
        );
      })}
    </svg>
  );
}
