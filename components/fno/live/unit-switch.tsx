"use client";

import type { LevelUnit, TrailUnit } from "@/lib/fno/chain-view";

export const LEVEL_UNITS: [LevelUnit, string][] = [
  ["price", "Price"],
  ["pts", "Pts"],
  ["rs", "₹"],
];
export const TRAIL_UNITS: [TrailUnit, string][] = [
  ["pts", "Pts"],
  ["rs", "₹"],
];

/** Small segmented switch for the unit a stop / target / trailing box is typed in. */
export function UnitSwitch<U extends string>({
  label,
  units,
  value,
  onChange,
  disabled = false,
}: {
  label: string;
  units: [U, string][];
  value: U;
  onChange: (u: U) => void;
  disabled?: boolean;
}) {
  return (
    <span className="flex flex-none gap-0.5 rounded-[7px] bg-f-pn2 p-0.5 text-[11px]" role="group" aria-label={label}>
      {units.map(([u, text]) => (
        <button
          key={u}
          type="button"
          aria-pressed={value === u}
          disabled={disabled}
          onClick={() => value !== u && onChange(u)}
          className={`rounded-[5px] px-2 py-0.5 font-bold disabled:opacity-40 ${value === u ? "bg-f-am text-f-on" : "text-f-mu hover:text-f-tx"}`}
        >
          {text}
        </button>
      ))}
    </span>
  );
}
