"use client";

import { useEffect, useRef, useState } from "react";

import { dayLabel, GROUPS, type FnoLevels, type LevelGroup } from "@/lib/fno/levels";

const DAY_COLOR = { FORMING: "text-zinc-400", TREND_UP: "text-emerald-400", TREND_DOWN: "text-red-400", RANGE: "text-amber-300" } as const;

/** Chart header: the day type chip (tap for the reasons) and the level groups on / off. */
export function LevelsMenu({ data, on, toggle }: { data: FnoLevels | undefined; on: LevelGroup[]; toggle: (g: LevelGroup) => void }) {
  const [open, setOpen] = useState<"day" | "groups" | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(null);
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open]);
  const day = data?.day;
  const btn = "flex h-8 shrink-0 items-center gap-1 rounded-md px-2 text-xs font-semibold hover:bg-zinc-800";

  return (
    <div ref={box} className="relative flex items-center">
      {day && (
        <button type="button" onClick={() => setOpen(open === "day" ? null : "day")} className={`${btn} ${DAY_COLOR[day.kind]}`} data-testid="day-type" aria-expanded={open === "day"}>
          {dayLabel(day.kind)}
        </button>
      )}
      <button type="button" onClick={() => setOpen(open === "groups" ? null : "groups")} className={`${btn} text-zinc-300`} aria-expanded={open === "groups"}>
        Levels
      </button>
      {open === "day" && day && (
        <div className="absolute right-0 top-9 z-30 w-64 rounded-lg border border-zinc-800 bg-zinc-900 p-3 text-xs shadow-xl" data-testid="day-reasons">
          <b className={`text-sm ${DAY_COLOR[day.kind]}`}>{dayLabel(day.kind)}</b>
          <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-zinc-300">
            {day.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
          {data?.cpr && (
            <p className="mt-2 text-zinc-500">
              CPR width {data.cpr.width_pct}%{data.cpr.narrow ? " (narrow)" : ""}
            </p>
          )}
        </div>
      )}
      {open === "groups" && (
        <div className="absolute right-0 top-9 z-30 w-64 rounded-lg border border-zinc-800 bg-zinc-900 p-2 text-xs shadow-xl" data-testid="level-groups">
          {GROUPS.map((g) => (
            <label key={g.id} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 hover:bg-zinc-800">
              <input type="checkbox" checked={on.includes(g.id)} onChange={() => toggle(g.id)} className="h-3.5 w-3.5 accent-amber-500" />
              <i className="h-0.5 w-4 flex-none" style={{ background: g.color }} />
              <span className="text-zinc-200">{g.label}</span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
