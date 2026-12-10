"use client";

import { useState } from "react";

import { STALE_AFTER_S, ageSeconds } from "@/lib/fno/live";

/** A number that flashes green / red for a moment when its value moves. */
export function Flash({ value, children, className = "" }: { value: number; children: React.ReactNode; className?: string }) {
  const [st, setSt] = useState({ v: value, dir: "", n: 0 });
  if (st.v !== value) setSt({ v: value, dir: value > st.v ? "fno-flash-up" : "fno-flash-dn", n: st.n + 1 });
  return (
    <span key={st.n} className={`font-fmono tabular-nums ${st.n ? st.dir : ""} ${className}`}>
      {children}
    </span>
  );
}

/** Green when >= 0, red otherwise. */
export function Signed({ value, children, className = "" }: { value: number | null; children: React.ReactNode; className?: string }) {
  const tone = value === null ? "text-f-z" : value >= 0 ? "text-f-up" : "text-f-dn";
  return <span className={`font-fmono tabular-nums ${tone} ${className}`}>{children}</span>;
}

/** Red bar when prices are older than 5 s during market hours. */
export function StaleBar({ updatedAt, now, live, failed, slowed = false }: { updatedAt: number; now: number; live: boolean; failed: boolean; slowed?: boolean }) {
  const age = updatedAt && now ? ageSeconds(updatedAt, now) : 0;
  if (!live || age <= STALE_AFTER_S) return null;
  return (
    <div role="alert" className="flex-none border-b border-red-700 bg-[#3b0a0a] px-3.5 py-1.5 text-[13px] font-semibold text-red-200">
      ⚠ Prices {age} s old{slowed ? " · Angel rate limit, slowing down for a few seconds" : failed ? " · Angel not responding, retrying" : " · reconnecting"}
    </div>
  );
}

export function isStale(updatedAt: number, now: number, live: boolean): boolean {
  return live && !!updatedAt && !!now && ageSeconds(updatedAt, now) > STALE_AFTER_S;
}

export function Chevron({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden>
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

export function BackIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-[22px] w-[22px]" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M19 12H5m7-7-7 7 7 7" />
    </svg>
  );
}

/** Buy / Sell for an option. Without handlers they stay off (phone, until its redesign). */
export function TradeButtons({ big = false, onBuy, onSell }: { big?: boolean; onBuy?: () => void; onSell?: () => void }) {
  const off = !onBuy || !onSell;
  const cls = `${big ? "flex-1 py-3" : "px-7 py-2"} rounded-lg font-bold ${off ? "opacity-50 cursor-not-allowed" : "hover:brightness-110"}`;
  const tip = off ? "F&O paper trading comes in a later step" : undefined;
  return (
    <>
      <button type="button" disabled={off} title={tip} onClick={onBuy} className={`${cls} bg-f-up text-white`}>
        BUY
      </button>
      <button type="button" disabled={off} title={tip} onClick={onSell} className={`${cls} bg-f-dn text-white`}>
        SELL
      </button>
    </>
  );
}
