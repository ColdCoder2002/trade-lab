/** Pattern Lab trade rules: labels, value choices and a plain-words summary. Pure. */

import type { Outcome, PatternSetup, SkipReason, StopKind, TargetKind } from "@/lib/patterns/types";

export const STOP_KINDS: StopKind[] = ["pattern_atr", "pattern", "swing", "atr", "pct", "none"];
export const TARGET_KINDS: TargetKind[] = ["rr", "atr", "pct", "swing", "none"];

export const STOP_LABEL: Record<StopKind, string> = {
  pattern_atr: "Pattern + ATR buffer",
  pattern: "Pattern low / high",
  swing: "Swing low / high",
  atr: "ATR multiple",
  pct: "Fixed %",
  none: "No stop",
};

export const TARGET_LABEL: Record<TargetKind, string> = {
  rr: "Times the risk (R)",
  atr: "ATR multiple",
  pct: "Fixed %",
  swing: "Last swing high / low",
  none: "No target",
};

/** Value choices for kinds that take a number; the first is the default. */
export const STOP_VALUES: Partial<Record<StopKind, number[]>> = { atr: [1.5, 1, 2, 3], pct: [3, 2, 5, 8] };
export const TARGET_VALUES: Partial<Record<TargetKind, number[]>> = { rr: [2, 1, 1.5, 3], atr: [2, 1, 3, 4], pct: [5, 3, 8, 12] };

export const unit = (kind: StopKind | TargetKind) => (kind === "rr" ? "R" : kind === "atr" ? "× ATR" : kind === "pct" ? "%" : "");

export const OUTCOME_LABEL: Record<Outcome, string> = { target: "Target", stop: "Stop-loss", breakeven: "Breakeven stop", time: "Time exit" };

export const SKIP_LABEL: Record<SkipReason, string> = {
  neutral: "not traded (neutral)",
  untriggered: "never broke out",
  too_wide: "stop too far (> 3 ATR)",
  no_atr: "not enough history",
  no_room: "gapped past the stop",
};

export const DEFAULT_SETUP: Omit<PatternSetup, "symbol"> = {
  patterns: [],
  hold: 10,
  entry: "next_open",
  sl: "pattern_atr",
  sl_value: 1.5,
  target: "rr",
  target_value: 2,
  breakeven: false,
  years: 5,
  capital: 100_000,
  risk_pct: 1,
};

function stopWords(s: PatternSetup): string {
  switch (s.sl) {
    case "pattern_atr":
      return "stop just past the pattern's low (high for bearish) with a 0.1 ATR buffer, at least 0.5 ATR away";
    case "pattern":
      return "stop at the pattern's low (high for bearish)";
    case "swing":
      return "stop past the lowest low (highest high) of the last 10 candles, at least 0.5 ATR away";
    case "atr":
      return `stop ${s.sl_value} × ATR(14) from the entry`;
    case "pct":
      return `stop ${s.sl_value}% from the entry`;
    case "none":
      return "no stop-loss";
  }
}

function targetWords(s: PatternSetup): string {
  switch (s.target) {
    case "rr":
      return s.sl === "none" ? "no target (an R target needs a stop)" : `target ${s.target_value} × the risk`;
    case "atr":
      return `target ${s.target_value} × ATR(14)`;
    case "pct":
      return `target ${s.target_value}%`;
    case "swing":
      return "target at the last swing high (low for bearish) of the 20 candles before it";
    case "none":
      return "no target";
  }
}

/** The whole rule in one sentence, as the trades are tested. */
export function describeRules(s: PatternSetup): string {
  const entry = s.entry === "next_open" ? "Buy at the next candle's open" : "Buy when price breaks the pattern's high within 3 candles";
  const be = s.breakeven && s.sl !== "none" ? "; after +1R the stop moves to the entry" : "";
  const skip = s.sl !== "pct" && s.sl !== "none" ? " Trades whose stop is more than 3 ATR away are skipped." : "";
  const size = s.sl === "none" ? `₹${s.capital.toLocaleString("en-IN")} a trade` : `${s.risk_pct}% of ₹${s.capital.toLocaleString("en-IN")} risked a trade (never more than the capital)`;
  return `${entry} (bearish: sell short), ${stopWords(s)}, ${targetWords(s)}${be}; else exit at the close after ${s.hold} days. Size: ${size}, Angel One charges included.${skip}`;
}
