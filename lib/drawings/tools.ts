/** Drawing tool registry and the left rail groups (TradingView order). */

import { c, type ToolDef } from "@/lib/drawings/kit";
import { CHANNEL_TOOLS, PITCHFORK_TOOLS } from "@/lib/drawings/tools-channels";
import { FIB_TOOLS } from "@/lib/drawings/tools-fib";
import { LINE_TOOLS } from "@/lib/drawings/tools-lines";
import { CYCLE_TOOLS, GANN_TOOLS, PATTERN_TOOLS } from "@/lib/drawings/tools-patterns";
import { MEASURE_TOOLS, PROJECTION_TOOLS, VOLUME_TOOLS } from "@/lib/drawings/tools-projection";
import { ARROW_TOOLS, BRUSH_TOOLS, EMOJI_TOOL, SHAPE_TOOLS, TEXT_TOOLS } from "@/lib/drawings/tools-shapes";
import type { ToolKind } from "@/lib/drawings/types";

export type { ToolDef, View } from "@/lib/drawings/kit";

export const TOOLS: ToolDef[] = [
  ...LINE_TOOLS,
  ...CHANNEL_TOOLS,
  ...PITCHFORK_TOOLS,
  ...FIB_TOOLS,
  ...GANN_TOOLS,
  ...PATTERN_TOOLS,
  ...CYCLE_TOOLS,
  ...PROJECTION_TOOLS,
  ...VOLUME_TOOLS,
  ...MEASURE_TOOLS,
  ...BRUSH_TOOLS,
  ...ARROW_TOOLS,
  ...SHAPE_TOOLS,
  ...TEXT_TOOLS,
  EMOJI_TOOL,
];

const BY_KIND = new Map(TOOLS.map((t) => [t.kind, t]));
export const toolByKind = (k: string) => BY_KIND.get(k as ToolKind);

const kinds = (...lists: ToolDef[][]) => lists.flat().map((t) => t.kind);

/** Rail groups. Ruler and zoom have their own buttons. */
export const TOOL_GROUPS: { id: string; label: string; kinds: ToolKind[] }[] = [
  { id: "lines", label: "Trend line tools", kinds: kinds(LINE_TOOLS, CHANNEL_TOOLS, PITCHFORK_TOOLS) },
  { id: "fib", label: "Gann and Fibonacci tools", kinds: kinds(FIB_TOOLS, GANN_TOOLS) },
  { id: "patterns", label: "Patterns", kinds: kinds(PATTERN_TOOLS, CYCLE_TOOLS) },
  { id: "forecast", label: "Forecasting and measurement tools", kinds: [...kinds(PROJECTION_TOOLS, VOLUME_TOOLS), "pricerange", "daterange", "dprange"] },
  { id: "shapes", label: "Geometric shapes", kinds: kinds(BRUSH_TOOLS, ARROW_TOOLS, SHAPE_TOOLS) },
  { id: "text", label: "Annotation tools", kinds: kinds(TEXT_TOOLS) },
];

export const ICONS = {
  cursorCross: "M14 4v8M14 16v8M4 14h8M16 14h8",
  cursorDot: c(14, 14, 3),
  cursorArrow: "M9 5l12 9-5.5 1.2L19 22l-2.4 1.1-3.4-6.8L9 20z",
  eraser: "M10 22h12M5.5 17.5l9-9a2 2 0 0 1 2.8 0l3.2 3.2a2 2 0 0 1 0 2.8L14 21H9.5z M10 13l5 5",
  magnet: "M7 6v8a7 7 0 0 0 14 0V6h-4v8a3 3 0 0 1-6 0V6zM7 10h4M17 10h4",
  stay: "M5 23l3-1 12-12-2-2L6 20zM16 6l2-2 4 4-2 2M19 19l4 4M23 19l-4 4",
  lock: "M8 13h12v10H8zM10.5 13V9.5a3.5 3.5 0 0 1 7 0V13",
  unlock: "M8 13h12v10H8zM10.5 13V9.5a3.5 3.5 0 0 1 6.8-1.2",
  eye: "M3 14s4-7 11-7 11 7 11 7-4 7-11 7S3 14 3 14zM14 17a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  eyeOff: "M4 4l20 20M11.5 7.4A11 11 0 0 1 14 7c7 0 11 7 11 7a19 19 0 0 1-3.4 4.3M7.5 7.8C4.6 9.8 3 14 3 14s4 7 11 7a10.6 10.6 0 0 0 5.6-1.6",
  trash: "M6 8h16M11.5 12v8M16.5 12v8M8 8l1 15h10l1-15M11 8V5h6v3",
  gear: "M14 17a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM14 4l2 3 3.5-1 .5 3.5 3 2-2 3 2 3-3 2-.5 3.5L16 21l-2 3-2-3-3.5 1-.5-3.5-3-2 2-3-2-3 3-2L8.5 6 12 7z",
  ruler: "M4 20L20 4l4 4L8 24zM8 16l2 2M11 13l2 2M14 10l2 2M17 7l2 2",
  zoomIn: "M12 12m-8 0a8 8 0 1 0 16 0a8 8 0 1 0-16 0M18 18l7 7M12 8v8M8 12h8",
  zoomOut: "M12 12m-8 0a8 8 0 1 0 16 0a8 8 0 1 0-16 0M18 18l7 7M8 12h8",
  tree: "M5 5h6v5H5zM5 18h6v5H5zM17 11h6v5h-6zM8 10v8M8 13.5h9",
} as const;

/** Keyboard shortcut (e.g. Alt+T, Alt+Shift+R) → tool. Uses key codes so it works on macOS too. */
export function toolForShortcut(e: { altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey?: boolean; code: string }): ToolKind | null {
  if (!e.altKey || e.ctrlKey || e.metaKey || !e.code.startsWith("Key")) return null;
  const k = `Alt+${e.shiftKey ? "Shift+" : ""}${e.code.slice(3)}`;
  return TOOLS.find((t) => t.shortcut === k)?.kind ?? null;
}
