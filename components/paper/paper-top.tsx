"use client";

/** Top of the Paper page in the ink look: the summary band (no account total: that lives in
 * Funds), the Equity / MTF / F&O switch and the section tabs. */

import { motion } from "motion/react";

import { rupees } from "@/lib/format";
import { changePct, minus, share } from "@/lib/paper/view";
import type { Funds } from "@/lib/paper/types";
import { MASK } from "@/components/paper/use-hide";

const tone = (v: string) => (Number(v) < 0 ? "text-ink-down" : Number(v) > 0 ? "text-ink-up" : "text-ink-text");

export function SummaryBand({ f, hidden, marketOpen }: { f: Funds; hidden: boolean; marketOpen: boolean }) {
  const held = minus(f.invested, f.mtf_margin);
  const holdShare = share(held, f.invested);
  const mtfShare = share(f.mtf_margin, f.invested);
  const amt = (v: string, signed = false) => (hidden ? MASK : rupees(v, signed));
  const tiles: { label: string; value: string; cls: string; sub: string; subCls: string }[] = [
    { label: "Invested", value: amt(f.invested), cls: "", sub: hidden ? "" : `holdings ${rupees(held)} + MTF ${rupees(f.mtf_margin)}`, subCls: "text-ink-faint" },
    { label: "Current value", value: amt(f.current), cls: "", sub: `${changePct(f.current, f.invested)}% on invested`, subCls: tone(minus(f.current, f.invested)) },
    { label: "Total P&L", value: amt(f.total_pnl, true), cls: hidden ? "" : tone(f.total_pnl), sub: hidden ? "after charges" : `after ${rupees(f.charges)} charges`, subCls: "text-ink-faint" },
    { label: "Today", value: amt(f.day_pnl, true), cls: hidden ? "" : tone(f.day_pnl), sub: marketOpen ? "live" : "last close", subCls: "text-ink-faint" },
  ];
  return (
    <section aria-label="Paper summary" className="overflow-hidden rounded-[10px] border border-ink-line bg-ink-surface">
      <div className="grid grid-cols-2 lg:grid-cols-4">
        {tiles.map((t, i) => (
          <div key={t.label} className={`min-w-0 border-ink-line px-4 py-3.5 sm:px-5 sm:py-4 ${i % 2 === 0 ? "border-r" : ""} ${i < 2 ? "border-b lg:border-b-0" : ""} ${i === 1 ? "lg:border-r" : ""}`}>
            <p className="text-xs text-ink-muted">{t.label}</p>
            <p className={`mt-1 truncate font-num text-lg font-semibold tabular-nums tracking-tight sm:text-2xl ${t.cls}`}>{t.value}</p>
            {t.sub && <p className={`mt-0.5 truncate font-num text-[11.5px] tabular-nums ${t.subCls}`}>{t.sub}</p>}
          </div>
        ))}
      </div>
      {Number(f.invested) > 0 && (
        <div className="border-t border-ink-line px-4 py-3 sm:px-5">
          <div className="flex h-2 gap-0.5 overflow-hidden rounded-sm" aria-hidden>
            <i style={{ width: `${holdShare}%` }} className="bg-ink-text" />
            {Number(f.mtf_margin) > 0 && <i style={{ width: `${mtfShare}%` }} className="bg-ink-warn" />}
          </div>
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-ink-muted">
            <span>
              <i className="mr-1.5 inline-block h-2 w-2 bg-ink-text" />
              Holdings <span className="font-num text-ink-text">{holdShare}% of invested</span>
            </span>
            {Number(f.mtf_margin) > 0 && (
              <span>
                <i className="mr-1.5 inline-block h-2 w-2 bg-ink-warn" />
                MTF, your money <span className="font-num text-ink-text">{mtfShare}%</span>
              </span>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

export function SegmentSwitch<T extends string>({ value, options, onChange }: { value: T; options: { id: T; label: string; n?: number }[]; onChange: (v: T) => void }) {
  return (
    <div role="tablist" aria-label="Segment" className="flex gap-0.5 rounded-lg border border-ink-line p-[3px]">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="tab"
          aria-selected={value === o.id}
          onClick={() => onChange(o.id)}
          className={`min-h-8 rounded-md px-3 text-[13px] transition-colors sm:px-4 ${value === o.id ? "bg-ink-text font-semibold text-ink-on" : "font-medium text-ink-muted hover:text-ink-text"}`}
        >
          {o.label}
          {o.n ? <span className={`ml-1 font-num text-[11px] ${value === o.id ? "opacity-70" : "text-ink-faint"}`}>{o.n}</span> : null}
        </button>
      ))}
    </div>
  );
}

export function SectionTabs<T extends string>({ value, tabs, onChange }: { value: T; tabs: { id: T; label: string; n?: number | string }[]; onChange: (v: T) => void }) {
  return (
    <nav aria-label="Paper sections" className="no-scrollbar sticky top-0 z-10 -mx-4 flex gap-1 overflow-x-auto border-b border-ink-line bg-ink-bg px-2 sm:static sm:mx-0 sm:px-0">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          onClick={() => onChange(t.id)}
          aria-pressed={value === t.id}
          className={`relative min-h-11 shrink-0 px-3 text-sm sm:px-3.5 ${value === t.id ? "font-semibold text-ink-text" : "text-ink-muted hover:text-ink-text"}`}
        >
          {t.label}
          {t.n ? <span className="ml-1.5 font-num text-[11.5px] text-ink-faint">{t.n}</span> : null}
          {value === t.id && <motion.span layoutId="paper-tab" className="absolute inset-x-2 bottom-0 h-0.5 bg-ink-text" />}
        </button>
      ))}
    </nav>
  );
}
