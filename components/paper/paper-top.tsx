"use client";

/** Top of the Paper page in the ink look: the summary (no account total: that lives in Funds),
 * the Equity / MTF / F&O switch and the section tabs. */

import { motion } from "motion/react";

import { rupees } from "@/lib/format";
import { changePct, minus, share } from "@/lib/paper/view";
import type { Funds } from "@/lib/paper/types";
import { MASK } from "@/components/paper/use-hide";

const tone = (v: string) => (Number(v) < 0 ? "text-ink-down" : Number(v) > 0 ? "text-ink-up" : "text-ink-text");

/** Desktop: four tiles in a row and the holdings / MTF split. Phone: one card, current value
 * big, the other three small under it. */
export function SummaryBand({ f, hidden, phone = true }: { f: Funds; hidden: boolean; phone?: boolean }) {
  const held = minus(f.invested, f.mtf_margin);
  const holdShare = share(held, f.invested);
  const mtfShare = share(f.mtf_margin, f.invested);
  const hasMtf = Number(f.mtf_margin) > 0;
  const amt = (v: string, signed = false) => (hidden ? MASK : rupees(v, signed));
  const gain = minus(f.current, f.invested);
  const pct = `${changePct(f.current, f.invested)}%`;
  const split = Number(f.invested) > 0 && (
    <div className="flex h-1.5 gap-0.5 overflow-hidden rounded-sm" aria-hidden>
      <i style={{ width: `${holdShare}%` }} className="bg-ink-text" />
      {hasMtf && <i style={{ width: `${mtfShare}%` }} className="bg-ink-warn" />}
    </div>
  );
  const tiles: { label: string; value: string; cls: string; sub?: string; subCls?: string }[] = [
    { label: "Invested", value: amt(f.invested), cls: "" },
    { label: "Current value", value: amt(f.current), cls: "", sub: pct, subCls: tone(gain) },
    { label: "Total P&L", value: amt(f.total_pnl, true), cls: hidden ? "" : tone(f.total_pnl) },
    { label: "Today", value: amt(f.day_pnl, true), cls: hidden ? "" : tone(f.day_pnl) },
  ];
  return (
    <>
      <section aria-label="Paper summary" className="hidden overflow-hidden rounded-[10px] border border-ink-line bg-ink-surface md:block">
        <div className="grid grid-cols-4">
          {tiles.map((t, i) => (
            <div key={t.label} className={`min-w-0 px-5 py-4 ${i < 3 ? "border-r border-ink-line" : ""}`}>
              <p className="text-xs text-ink-muted">{t.label}</p>
              <p className={`mt-1 truncate font-num text-2xl font-semibold tabular-nums tracking-tight ${t.cls}`}>
                {t.value}
                {t.sub && <span className={`ml-2 text-xs font-medium ${t.subCls}`}>{t.sub}</span>}
              </p>
            </div>
          ))}
        </div>
        {split && (
          <div className="flex items-center gap-4 border-t border-ink-line px-5 py-3">
            <div className="flex-1">{split}</div>
            <span className="font-num text-xs text-ink-muted">
              Holdings <span className="text-ink-text">{holdShare}%</span>
              {hasMtf && (
                <>
                  {" · "}MTF <span className="text-ink-warn">{mtfShare}%</span>
                </>
              )}
            </span>
          </div>
        )}
      </section>

      {phone && (
      <section aria-label="Paper summary" className="rounded-[10px] border border-ink-line bg-ink-surface p-3.5 md:hidden">
        <p className="text-xs text-ink-muted">Current value</p>
        <p className="flex items-baseline gap-2">
          <span className="truncate font-num text-[26px] font-semibold tabular-nums tracking-tight">{amt(f.current)}</span>
          <span className={`font-num text-xs ${tone(gain)}`}>{pct}</span>
        </p>
        {split && <div className="mt-2.5">{split}</div>}
        <div className="mt-3 grid grid-cols-3 gap-2">
          {[tiles[0], tiles[2], tiles[3]].map((t) => (
            <div key={t.label} className="min-w-0">
              <p className="text-[11px] text-ink-muted">{t.label}</p>
              <p className={`truncate font-num text-[13px] tabular-nums ${t.cls}`}>{t.value}</p>
            </div>
          ))}
        </div>
      </section>
      )}
    </>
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
