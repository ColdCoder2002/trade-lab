/** The last few daily candles of a stock, with the pattern's candles shaded. */

import type { MiniPlan } from "@/lib/patterns/mini";

const W = 70;
const H = 56;
const STEP = 11;

export function MiniCandles({ plan }: { plan: MiniPlan }) {
  const { bars, marked, today } = plan;
  const slots = bars.length + (today ? 1 : 0);
  if (!slots) return null;
  const lo = Math.min(...bars.map((b) => b.low));
  const hi = Math.max(...bars.map((b) => b.h));
  const span = hi - lo || 1;
  const y = (v: number) => 4 + ((hi - v) / span) * (H - 8);
  const x0 = (W - (slots - 1) * STEP) / 2;
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden className="block">
      {[...marked].map((i) => (
        <rect key={`m${i}`} x={x0 + i * STEP - 5} y={1} width={10} height={H - 2} rx={3} fill="#fbbf24" fillOpacity={0.13} />
      ))}
      {bars.map((b, i) => {
        const x = x0 + i * STEP;
        const col = b.c >= b.o ? "#22c55e" : "#f43f5e";
        const top = y(Math.max(b.o, b.c));
        return (
          <g key={b.t}>
            <line x1={x} x2={x} y1={y(b.h)} y2={y(b.low)} stroke={col} strokeWidth={1.2} />
            <rect x={x - 3} y={top} width={6} height={Math.max(1.5, y(Math.min(b.o, b.c)) - top)} rx={1} fill={col} />
          </g>
        );
      })}
      {today && <rect x={x0 + bars.length * STEP - 3} y={H / 2 - 8} width={6} height={16} rx={1} fill="none" stroke="#a1a1aa" strokeDasharray="2 2" />}
    </svg>
  );
}
