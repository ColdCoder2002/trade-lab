/** Types shared by the chart terminal shell and its chart cells. */

import type { TreeApi } from "@/components/chart/chart-side";
import type { Kind } from "@/lib/api";
import type { CursorMode, Magnet, ToolKind } from "@/lib/drawings/types";

export type GlobalDraw = {
  tool: ToolKind | null;
  setTool: (k: ToolKind | null) => void;
  cursor: CursorMode;
  setCursor: (c: CursorMode) => void;
  magnet: Magnet;
  setMagnet: (m: Magnet) => void;
  stay: boolean;
  setStay: (v: boolean) => void;
  lockAll: boolean;
  setLockAll: (v: boolean) => void;
  hideAll: boolean;
  setHideAll: (v: boolean) => void;
  emoji: string;
  setEmoji: (e: string) => void;
};

/** What the shell (left rail, object tree) can do with the active chart. */
export type CellApi = TreeApi & { count: number; removeAll: () => void; zoomOut: () => void };

/** `open` / `high` / `low`: today's session so far (live quote), for today's daily candle. */
export type Meta = { name: string; kind: Kind; ltp?: string; change?: string; pct?: string; open?: string; high?: string; low?: string };
