/** Custom strategies saved in this browser (moves to the database in Phase 2 step 4). */

import type { Strategy } from "@/lib/backtest/types";

const KEY = "tl.custom-strategies.v1";
export const MAX_CUSTOM = 30;

export function loadCustom(): Strategy[] {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list) ? (list.filter((s) => s && typeof s === "object" && "id" in s && "entry" in s) as Strategy[]) : [];
  } catch {
    return [];
  }
}

export function saveCustom(list: Strategy[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX_CUSTOM)));
    return true;
  } catch {
    return false;
  }
}

/** Insert or replace by id; newest first. */
export function upsert(list: Strategy[], s: Strategy): Strategy[] {
  return [s, ...list.filter((x) => x.id !== s.id)].slice(0, MAX_CUSTOM);
}
