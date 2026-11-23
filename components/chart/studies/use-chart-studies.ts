"use client";

import { useEffect, useMemo, useState } from "react";

import type { Bar, Num } from "@/lib/indicators/indicators";
import { defById, newInstance, type IntervalGroup, type StudyDef, type StudyInstance } from "@/lib/indicators/studies";
import { loadDefaults, loadStudies, saveStudies } from "@/lib/indicators/study-store";

/** Indicators on one chart: the list (remembered), computed values and pane order. */
export function useChartStudies(bars: Bar[], group: IntervalGroup) {
  const [studies, setStudies] = useState<StudyInstance[]>(loadStudies);

  const outputs = useMemo(() => {
    const out = new Map<string, Record<string, Num[]>>();
    if (!bars.length) return out;
    for (const s of studies) {
      const def = defById(s.def);
      if (!def || !s.show[group]) continue;
      try {
        out.set(s.uid, def.compute(bars, s.inputs));
      } catch {
        // Bad inputs for this data: show nothing rather than break the chart.
      }
    }
    return out;
  }, [bars, studies, group]);

  // Each pane indicator that is drawn gets its own pane below the price, in list order.
  const paneOf = useMemo(() => {
    const m = new Map<string, number>();
    let n = 0;
    for (const s of studies) {
      const def = defById(s.def);
      if (def && outputs.has(s.uid)) m.set(s.uid, def.overlay ? 0 : ++n);
    }
    return m;
  }, [studies, outputs]);

  useEffect(() => saveStudies(studies), [studies]);

  const patch = (uid: string, next: StudyInstance | null) =>
    setStudies((list) => (next ? list.map((x) => (x.uid === uid ? next : x)) : list.filter((x) => x.uid !== uid)));

  const addStudy = (def: StudyDef) => setStudies((list) => [...list, newInstance(def, loadDefaults()[def.id])]);

  /** Swap a pane indicator with its neighbour pane. */
  const movePane = (uid: string, dir: -1 | 1) =>
    setStudies((list) => {
      const panes = list.map((x, i) => [x, i] as const).filter(([x]) => paneOf.get(x.uid));
      const at = panes.findIndex(([x]) => x.uid === uid);
      const other = panes[at + dir];
      if (at < 0 || !other) return list;
      const next = [...list];
      [next[panes[at][1]], next[other[1]]] = [next[other[1]], next[panes[at][1]]];
      return next;
    });

  const counts: Record<string, number> = {};
  for (const s of studies) counts[s.def] = (counts[s.def] ?? 0) + 1;

  return { studies, outputs, paneOf, counts, patch, addStudy, movePane };
}
