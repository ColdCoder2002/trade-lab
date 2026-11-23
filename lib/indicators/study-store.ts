/** Chart indicators and per-indicator defaults, remembered in this browser. */

import { defaultStudies, sanitize, type StudyInstance } from "@/lib/indicators/studies";

const LAYOUT = "tl.chart.studies.v1";
const DEFAULTS = "tl.chart.study-defaults.v1";

function read(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private mode or full storage: settings just aren't remembered.
  }
}

export function loadStudies(): StudyInstance[] {
  const raw = read(LAYOUT);
  if (!Array.isArray(raw)) return defaultStudies();
  return raw.map(sanitize).filter((s): s is StudyInstance => s !== null);
}

export const saveStudies = (list: StudyInstance[]) => write(LAYOUT, list);

export function loadDefaults(): Record<string, Partial<StudyInstance>> {
  const raw = read(DEFAULTS);
  return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, Partial<StudyInstance>>) : {};
}

export function saveDefault(inst: StudyInstance) {
  const all = loadDefaults();
  const rest: Partial<StudyInstance> = { ...inst };
  delete rest.uid;
  delete rest.hidden;
  all[inst.def] = rest;
  write(DEFAULTS, all);
}
