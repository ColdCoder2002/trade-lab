/** Remembers the last style used per drawing tool (like TradingView), in this browser. */

import type { DrawStyle, ToolKind } from "./types";

const STYLE_KEY = "tl.chart.draw-style.v1";

/** New drawings of a kind start with the style last used for that kind (like TradingView). */
export function lastStyle(kind: ToolKind): Partial<DrawStyle> {
  try {
    const all = JSON.parse(localStorage.getItem(STYLE_KEY) ?? "{}") as Record<string, Partial<DrawStyle>>;
    const s = all[kind] ?? {};
    const keys = ["color", "width", "line", "textColor", "fontSize", "extendLeft", "extendRight"] as const;
    // Only keys that were saved, so defaults are not overwritten with undefined.
    return Object.fromEntries(keys.filter((k) => s[k] !== undefined).map((k) => [k, s[k]])) as Partial<DrawStyle>;
  } catch {
    return {};
  }
}

export function rememberStyle(kind: ToolKind, s: DrawStyle) {
  try {
    const all = JSON.parse(localStorage.getItem(STYLE_KEY) ?? "{}") as Record<string, Partial<DrawStyle>>;
    all[kind] = { color: s.color, width: s.width, line: s.line, textColor: s.textColor, fontSize: s.fontSize, extendLeft: s.extendLeft, extendRight: s.extendRight };
    localStorage.setItem(STYLE_KEY, JSON.stringify(all));
  } catch {
    // Not remembered in private mode.
  }
}
