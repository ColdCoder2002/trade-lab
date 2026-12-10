"use client";

import { NO_TRADES, type DayPnl } from "@/components/fno/desk/day-pnl";
import { BackIcon } from "@/components/fno/live/bits";
import { expiryLabel, f0, type Bar, type Side } from "@/lib/fno/live";

export const NUM = "font-fmono tabular-nums";

/** "NIFTY 15 Dec 25,750 Call" */
export function contractName(expiry: string, strike: string, side: Side): string {
  return `NIFTY ${expiryLabel(expiry)} ${f0(strike)} ${side === "ce" ? "Call" : "Put"}`;
}

const inr = (v: number) => `${v < 0 ? "−" : v > 0 ? "+" : ""}₹${Math.abs(v).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
export const pnlTone = (v: number) => (v > 0 ? "text-f-up" : v < 0 ? "text-f-dn" : "text-f-tx");
export const pnlText = inr;

/** Back arrow, a title block and buttons on the right. */
export function TopBar({ onBack, title, right }: { onBack: () => void; title: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="flex h-[54px] flex-none items-center gap-1.5 px-1.5">
      <button type="button" onClick={onBack} aria-label="Back" className="grid h-10 w-10 flex-none place-items-center rounded-full text-f-tx">
        <BackIcon />
      </button>
      <div className="min-w-0 flex-1 leading-tight">{title}</div>
      {right}
    </div>
  );
}

export function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} className="grid h-10 w-10 flex-none place-items-center rounded-full text-f-tx">
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
        {children}
      </svg>
    </button>
  );
}

export const CandleIcon = (
  <>
    <path d="M8 3v4M8 17v4M16 3v2M16 15v6" />
    <rect x="5" y="7" width="6" height="10" rx="1" />
    <rect x="13" y="5" width="6" height="10" rx="1" />
  </>
);

export function Pill({ on = false, onClick, children, label }: { on?: boolean; onClick?: () => void; children: React.ReactNode; label?: string }) {
  return (
    <button
      type="button"
      aria-pressed={onClick ? on : undefined}
      aria-label={label}
      onClick={onClick}
      className={`flex-none whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-semibold ${
        on ? "border-f-am bg-f-am text-f-on" : "border-f-ln2 bg-f-pn text-f-mu"
      }`}
    >
      {children}
    </button>
  );
}

export function Cap({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <span className={`text-[10.5px] font-semibold uppercase tracking-[.08em] text-f-z ${className}`}>{children}</span>;
}

/** Slide-up sheet over the screen; tap outside to close. */
export function Sheet({ open, onClose, children, label }: { open: boolean; onClose: () => void; children: React.ReactNode; label: string }) {
  return (
    <>
      <div
        aria-hidden
        onClick={onClose}
        className={`fixed inset-0 z-[60] bg-black/60 transition-opacity duration-300 ${open ? "opacity-100" : "pointer-events-none opacity-0"}`}
      />
      <div
        role="dialog"
        aria-label={label}
        aria-hidden={!open}
        className={`fno-noscroll fixed inset-x-0 bottom-0 z-[61] max-h-[88dvh] overflow-y-auto rounded-t-[22px] border-t border-f-ln2 bg-f-pn px-4 pb-5 pt-2 transition-transform duration-300 ${
          open ? "translate-y-0" : "translate-y-[105%]"
        }`}
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-sm bg-f-ln2" />
        {open && children}
      </div>
    </>
  );
}

/** Ring that fills with the share of today's trades in profit. */
export function WinRing({ wins, trades, size = 30 }: { wins: number; trades: number; size?: number }) {
  const r = size / 2 - 3;
  const len = 2 * Math.PI * r;
  const part = trades > 0 ? Math.min(1, wins / trades) : 0;
  return (
    <span className="relative flex-none" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" role="img" aria-label={`${wins} of ${trades} trades in profit`}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-f-ln2)" strokeWidth="3" />
        {part > 0 && (
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-f-up)" strokeWidth="3" strokeLinecap="round" strokeDasharray={`${part * len} ${len}`} />
        )}
      </svg>
      <b className={`${NUM} absolute inset-0 grid place-items-center ${size > 44 ? "text-[13px]" : "text-[9.5px]"}`}>
        {wins}/{trades}
      </b>
    </span>
  );
}

/** Today's P&L line at the bottom of a screen; tap opens the positions tab. */
export function PnlBar({ pnl = NO_TRADES, open = 0, onOpen }: { pnl?: DayPnl; open?: number; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      data-testid="phone-pnl"
      className="flex w-full flex-none items-center gap-2.5 border-t border-f-ln bg-f-pn px-4 py-2 text-left"
    >
      <WinRing wins={pnl.wins} trades={pnl.trades} />
      <span>
        <Cap>Today&apos;s P&amp;L</Cap>
        <b className={`${NUM} block text-base ${pnlTone(pnl.total)}`}>{inr(pnl.total)}</b>
      </span>
      <span className="ml-auto text-[13px] font-semibold text-f-z">{open} open ›</span>
    </button>
  );
}

/** Small area line of closes, green when the last close is at or above `base`. */
export function Spark({ bars, base, w = 130, h = 40, className = "" }: { bars: Bar[]; base?: number; w?: number; h?: number; className?: string }) {
  if (bars.length < 2) return <div style={{ height: h }} className={className} />;
  const closes = bars.map((b) => b.c);
  const ref = base ?? closes[0];
  const hi = Math.max(...closes, ref);
  const lo = Math.min(...closes, ref);
  const y = (v: number) => 3 + ((hi - v) / (hi - lo || 1)) * (h - 6);
  const x = (i: number) => (i / (closes.length - 1)) * w;
  const d = closes.map((c, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(c).toFixed(1)}`).join(" ");
  const up = closes[closes.length - 1] >= ref;
  const col = up ? "var(--color-f-up)" : "var(--color-f-dn)";
  const id = `sp${up ? "u" : "d"}${w}${h}`;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" width="100%" height={h} className={className} aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={col} stopOpacity=".22" />
          <stop offset="1" stopColor={col} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${d} L${w} ${h} L0 ${h}Z`} fill={`url(#${id})`} />
      <path d={d} fill="none" stroke={col} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
      {base !== undefined && <line x1="0" x2={w} y1={y(ref)} y2={y(ref)} stroke="var(--color-f-z)" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />}
    </svg>
  );
}
