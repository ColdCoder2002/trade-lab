"use client";

/** The day's F&O paper P&L. Trades arrive with the F&O paper engine (next step); until then
 * every figure is zero. */
export type DayPnl = { total: number; realised: number; open: number; trades: number; wins: number };

export const NO_TRADES: DayPnl = { total: 0, realised: 0, open: 0, trades: 0, wins: 0 };

const inr = (v: number) => `${v < 0 ? "−" : v > 0 ? "+" : ""}₹${Math.abs(v).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const tone = (v: number) => (v > 0 ? "text-f-up" : v < 0 ? "text-f-dn" : "text-f-tx");

/** Small P&L tag for the bottom corner of the Nifty chart. */
export function PnlBadge({ pnl }: { pnl: DayPnl }) {
  return (
    <div className="pointer-events-none absolute bottom-10 left-3 z-10 rounded-lg border border-f-ln bg-f-pn/90 px-3 py-1.5 backdrop-blur" data-testid="pnl-badge">
      <span className="text-[11px] text-f-mu">Today&apos;s P&amp;L </span>
      <b className={`font-fmono tabular-nums ${tone(pnl.total)}`}>{inr(pnl.total)}</b>
    </div>
  );
}

/** Ring that fills with the share of today's trades in profit. */
function WinRing({ wins, trades }: { wins: number; trades: number }) {
  const r = 26;
  const len = 2 * Math.PI * r;
  const part = trades > 0 ? Math.min(1, wins / trades) : 0;
  return (
    <svg viewBox="0 0 64 64" className="h-16 w-16 flex-none" role="img" aria-label={`${wins} of ${trades} trades in profit`}>
      <circle cx="32" cy="32" r={r} fill="none" stroke="var(--color-f-ln)" strokeWidth="7" />
      {part > 0 && (
        <circle
          cx="32"
          cy="32"
          r={r}
          fill="none"
          stroke="var(--color-f-up)"
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={`${part * len} ${len}`}
          transform="rotate(-90 32 32)"
          className="transition-[stroke-dasharray] duration-700"
        />
      )}
      <text x="32" y="36.5" textAnchor="middle" className="fill-f-tx font-fmono text-[13px] font-bold">
        {wins}/{trades}
      </text>
    </svg>
  );
}

/** The day's P&L next to the chain (desktop): a win ring, the total and its parts. */
export function DayPnlCard({ pnl }: { pnl: DayPnl }) {
  return (
    <section className="flex flex-none items-center gap-4 border-t border-f-ln bg-f-pn px-4 py-3" aria-label="Today's P&L" data-testid="day-pnl">
      <WinRing wins={pnl.wins} trades={pnl.trades} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between">
          <h3 className="text-[11px] font-medium uppercase tracking-[.08em] text-f-mu">Today&apos;s P&amp;L · Paper</h3>
          <span className="text-[11px] font-medium text-f-z">
            {pnl.wins} of {pnl.trades} in profit
          </span>
        </div>
        <p className={`mt-0.5 font-fmono text-[26px] font-extrabold leading-tight tabular-nums ${tone(pnl.total)}`}>{inr(pnl.total)}</p>
        <div className="mt-1 flex gap-4 text-xs font-medium text-f-mu">
          <span>
            Booked <b className={`font-fmono font-semibold tabular-nums ${tone(pnl.realised)}`}>{inr(pnl.realised)}</b>
          </span>
          <span>
            Open <b className={`font-fmono font-semibold tabular-nums ${tone(pnl.open)}`}>{inr(pnl.open)}</b>
          </span>
          <span>
            Trades <b className="font-fmono font-semibold tabular-nums text-f-tx">{pnl.trades}</b>
          </span>
        </div>
      </div>
    </section>
  );
}
