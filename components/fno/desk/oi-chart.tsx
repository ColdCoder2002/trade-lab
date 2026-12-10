"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { oiBar, oiMax } from "@/lib/fno/chain-view";
import { compact, f0, f2, oiChange, type LiveSnapshot, type PrevOi } from "@/lib/fno/live";

const H = 150;
const PAD_B = 18;
const CE = "248,113,113";
const PE = "52,211,153";

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, w };
}

/** Call and put OI at every strike in the window, with today's added (solid) and cut (hollow)
 * parts and the spot line. */
export function OiChart({ snap, prevOi }: { snap: LiveSnapshot; prevOi: PrevOi | undefined }) {
  const { ref, w } = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const rows = snap.rows;
  const max = useMemo(() => oiMax(rows, prevOi), [rows, prevOi]);
  const n = rows.length;
  const slot = n ? w / n : 0;
  const bw = Math.max(2, Math.min(14, slot * 0.34));
  const plot = H - PAD_B;
  const spot = Number(snap.spot.ltp);
  const every = Math.max(1, Math.ceil(56 / Math.max(slot, 1)));

  // x of the spot between the two strikes around it
  let spotX: number | null = null;
  for (let i = 0; i < n - 1; i++) {
    const a = Number(rows[i].strike);
    const b = Number(rows[i + 1].strike);
    if (spot >= a && spot <= b) spotX = slot * (i + 0.5 + (spot - a) / (b - a || 1));
  }

  const bar = (x: number, b: ReturnType<typeof oiBar>, rgb: string, key: string) => {
    const hBase = b.base * plot;
    const hAdd = b.added * plot;
    const hCut = b.cut * plot;
    return (
      <g key={key}>
        <rect x={x} y={plot - hBase} width={bw} height={hBase} fill={`rgba(${rgb},.5)`} />
        <rect x={x} y={plot - hBase - hAdd} width={bw} height={hAdd} fill={`rgba(${rgb},.9)`} />
        {hCut > 0 && <rect x={x + 0.5} y={plot - hBase - hCut} width={bw - 1} height={hCut} fill="none" stroke={`rgba(${rgb},.8)`} strokeDasharray="2 2" />}
      </g>
    );
  };

  const hr = hover === null ? null : rows[hover];
  return (
    <div className="relative h-full min-h-0" ref={ref} data-testid="oi-chart" onMouseLeave={() => setHover(null)}>
      {w > 0 && (
        <svg width={w} height={H} className="block">
          {[0.25, 0.5, 0.75].map((f) => (
            <line key={f} x1={0} x2={w} y1={plot * (1 - f)} y2={plot * (1 - f)} stroke="var(--color-f-ln)" strokeWidth={1} />
          ))}
          {rows.map((r, i) => {
            const cx = slot * (i + 0.5);
            return (
              <g key={r.strike} onMouseEnter={() => setHover(i)}>
                <rect x={slot * i} y={0} width={slot} height={H} fill={hover === i ? "var(--color-f-pn2)" : "transparent"} />
                {bar(cx - bw - 1, oiBar(r.ce, prevOi, max), CE, "ce")}
                {bar(cx + 1, oiBar(r.pe, prevOi, max), PE, "pe")}
                {i % every === 0 && (
                  <text x={cx} y={H - 4} textAnchor="middle" fontSize={10} fill="var(--color-f-z)" className="font-fmono">
                    {f0(r.strike)}
                  </text>
                )}
              </g>
            );
          })}
          {spotX !== null && (
            <g pointerEvents="none">
              <line x1={spotX} x2={spotX} y1={0} y2={plot} stroke="var(--color-f-tx)" strokeDasharray="3 3" />
              <text x={spotX + 4} y={11} fontSize={10} fill="var(--color-f-tx)" className="font-fmono">
                {f2(snap.spot.ltp)}
              </text>
            </g>
          )}
        </svg>
      )}
      {hr && hover !== null && (
        <div
          className="pointer-events-none absolute top-1 z-10 rounded-md border border-f-ln2 bg-f-pn px-2 py-1 font-fmono text-[11px] tabular-nums shadow-lg"
          style={hover < n / 2 ? { left: slot * (hover + 1) + 4 } : { right: w - slot * hover + 4 }}
        >
          <b>{f0(hr.strike)}</b>
          <div className="text-f-ce">
            CE {compact(hr.ce?.oi)} <Chg q={hr.ce} prevOi={prevOi} />
          </div>
          <div className="text-f-pe">
            PE {compact(hr.pe?.oi)} <Chg q={hr.pe} prevOi={prevOi} />
          </div>
        </div>
      )}
    </div>
  );
}

function Chg({ q, prevOi }: { q: Parameters<typeof oiChange>[0]; prevOi: PrevOi | undefined }) {
  const c = oiChange(q, prevOi);
  if (!c) return null;
  return <span className={c.chg >= 0 ? "text-f-up" : "text-f-dn"}>({c.chg >= 0 ? "+" : ""}{compact(c.chg)})</span>;
}

export const OI_CHART_H = H;
