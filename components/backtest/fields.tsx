"use client";

/** Small form controls shared by the backtest setup. */

import type { Term } from "@/lib/backtest/glossary";
import { Info } from "@/components/backtest/info";

export function Label({ text, hint, term, children }: { text: string; hint?: string; term?: Term; children: React.ReactNode }) {
  return (
    <div className="block min-w-0 text-xs text-zinc-400">
      <span className="mb-1 flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5">
          {text}
          {term && <Info term={term} label={text} />}
        </span>
        {hint && <span className="truncate text-[10px] text-zinc-500">{hint}</span>}
      </span>
      {children}
    </div>
  );
}

export function Collapsible({
  title,
  summary,
  open,
  onToggle,
  children,
}: {
  title: string;
  summary: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-zinc-800">
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-3 px-3 py-2.5 text-left">
        <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">{title}</span>
        <span className="min-w-0 flex-1 truncate text-xs text-zinc-500">{summary}</span>
        <span className={`text-zinc-500 transition-transform ${open ? "rotate-180" : ""}`}>▾</span>
      </button>
      {open && <div className="border-t border-zinc-800 p-3">{children}</div>}
    </div>
  );
}

const box =
  "w-full rounded-lg border border-zinc-800 bg-zinc-900/60 px-2.5 py-1.5 text-sm text-zinc-100 outline-none focus:border-emerald-500 disabled:opacity-50";

export function TextInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`${box} tabular-nums ${props.className ?? ""}`} />;
}

export function Select<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)} className={box}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string; disabled?: boolean }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          disabled={o.disabled}
          onClick={() => onChange(o.value)}
          className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-30 ${
            value === o.value ? "bg-emerald-600 on-accent" : "bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Check({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="accent-emerald-500" />
      {children}
    </label>
  );
}

