import type { Interval, Range } from "@/lib/api";

// Each candle size always loads all the history we keep for it.
export const INTERVALS: { id: Interval; label: string; range: Range; history: string }[] = [
  { id: "5m", label: "5m", range: "1w", history: "5 days" },
  { id: "15m", label: "15m", range: "6m", history: "6 months" },
  { id: "1h", label: "1h", range: "all", history: "2 years" },
  { id: "2h", label: "2h", range: "all", history: "2 years" },
  { id: "4h", label: "4h", range: "all", history: "2 years" },
  { id: "1d", label: "1D", range: "5y", history: "5 years" },
  { id: "1w", label: "1W", range: "5y", history: "5 years" },
  { id: "1mo", label: "1M", range: "all", history: "5 years" },
];
