"use client";

/** Small shared pieces of the ink look used across the Paper tabs. */

import { AnimatePresence, motion } from "motion/react";
import { useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** Green / red / plain text class for a signed amount. */
export const tone = (v: string | number | null | undefined) => (Number(v ?? 0) < 0 ? "text-ink-down" : Number(v ?? 0) > 0 ? "text-ink-up" : "");

/** "+3.57%" / "-0.22%" from a number-ish percent. */
export const pctText = (v: string | number | null | undefined) => {
  const n = Number(v ?? 0);
  return `${n < 0 ? "-" : "+"}${Math.abs(n).toFixed(2)}%`;
};

export const card = "rounded-[10px] border border-ink-line bg-ink-surface";
export const btn = "inline-flex min-h-9 items-center justify-center rounded-md border border-ink-line px-3 text-[13px] font-medium text-ink-dim hover:border-ink-muted hover:text-ink-text";
export const btnSolid = "inline-flex min-h-9 items-center justify-center rounded-md bg-ink-text px-3 text-[13px] font-semibold text-ink-on hover:opacity-90";
export const btnDanger = "inline-flex min-h-9 items-center justify-center rounded-md border border-ink-down/50 px-3 text-[13px] font-semibold text-ink-down hover:bg-ink-down/10";
export const chip = (on: boolean) =>
  `inline-flex min-h-8 shrink-0 items-center rounded-md border px-3 text-[12.5px] ${on ? "border-ink-text bg-ink-text font-semibold text-ink-on" : "border-ink-line font-medium text-ink-dim hover:text-ink-text"}`;

/** Phone bottom sheet: slides up over the page, tap outside or Escape to close. */
export function Sheet({ open, onClose, label, children }: { open: boolean; onClose: () => void; label: string; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [open, onClose]);
  if (typeof document === "undefined") return null;
  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[70] font-plex text-ink-text">
          <motion.button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-black/60" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
          <motion.section
            role="dialog"
            aria-label={label}
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "tween", duration: 0.26, ease: [0.2, 0.8, 0.2, 1] }}
            className="no-scrollbar absolute inset-x-0 bottom-0 max-h-[88vh] overflow-y-auto rounded-t-2xl border-t border-ink-line bg-ink-raised px-[18px] pb-[calc(env(safe-area-inset-bottom)+24px)] pt-3"
          >
            <div className="mx-auto mb-3.5 h-1 w-9 rounded-full bg-ink-bar" />
            {children}
          </motion.section>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
