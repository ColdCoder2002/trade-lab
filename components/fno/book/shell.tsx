"use client";

import { RequireLogin } from "@/components/auth/require-login";
import { BottomNav, PhoneTop } from "@/components/fno/phone/home";
import { useDesktop } from "@/hooks/use-desktop";

/** Desktop: under the F&O bar; phone: own header and the bottom tabs. */
export function BookShell({ tab, children }: { tab: string; children: (desktop: boolean) => React.ReactNode }) {
  return (
    <RequireLogin>
      <Frame tab={tab}>{children}</Frame>
    </RequireLogin>
  );
}

function Frame({ tab, children }: { tab: string; children: (desktop: boolean) => React.ReactNode }) {
  const desktop = useDesktop();
  if (!desktop)
    return (
      <div className="flex h-dvh flex-col overflow-hidden text-f-tx">
        <PhoneTop />
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-5">{children(false)}</div>
        <BottomNav active={tab} />
      </div>
    );
  return <div className="w-full px-5 py-5 text-f-tx">{children(true)}</div>;
}

export function Loading({ error }: { error?: Error | null }) {
  if (error) return <p className="mt-20 text-center text-sm text-f-dn">{error.message}</p>;
  return <p className="mt-20 text-center text-sm text-f-mu">Loading…</p>;
}

/** ₹ with paise only when needed: 1,23,456 / 98.50 */
export function money(v: string | number, sign = false): string {
  const n = Number(v);
  const s = n < 0 ? "-" : sign && n > 0 ? "+" : "";
  const a = Math.abs(n);
  const digits = Number.isInteger(a) || a >= 1000 ? 0 : 2;
  return `${s}₹${a.toLocaleString("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

export function tone(v: string | number | null | undefined): string {
  const n = Number(v ?? 0);
  return n > 0 ? "text-f-up" : n < 0 ? "text-f-dn" : "text-f-tx";
}

export function Panel({ title, right, children, className = "" }: { title?: string; right?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`min-w-0 rounded-xl border border-f-ln bg-f-pn p-4 ${className}`}>
      {(title || right) && (
        <div className="mb-3 flex items-center justify-between gap-3">
          {title && <h2 className="text-[11px] font-semibold uppercase tracking-wide text-f-z">{title}</h2>}
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

export function Switch({ on, onChange, disabled, label }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`relative h-6 w-11 flex-none rounded-full border transition-colors disabled:opacity-40 ${on ? "border-f-up bg-f-up/80" : "border-f-ln2 bg-f-pn2"}`}
    >
      <span className={`absolute top-0.5 h-[18px] w-[18px] rounded-full bg-f-tx transition-all ${on ? "left-[22px]" : "left-0.5"}`} />
    </button>
  );
}
