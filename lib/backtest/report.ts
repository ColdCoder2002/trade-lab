/** Helpers for the backtest report: holding periods, charge explanations, the last run. */

import { stopText, trailText } from "@/lib/backtest/form";
import type { BacktestResult, BacktestTrade, ChargesBreakdown } from "@/lib/backtest/types";

/** 3 -> "3 days", 45 -> "1 mo 15 d", 400 -> "1 yr 1 mo". */
export function holdLabel(days: number): string {
  if (days < 1) return "same day";
  if (days < 31) return `${days} day${days === 1 ? "" : "s"}`;
  if (days < 365) {
    const m = Math.floor(days / 30.4);
    const d = Math.round(days - m * 30.4);
    return d ? `${m} mo ${d} d` : `${m} mo`;
  }
  const months = Math.round(days / 30.44);
  const y = Math.floor(months / 12);
  const m = months % 12;
  return m ? `${y} yr ${m} mo` : `${y} yr`;
}

export type Holding = { avg: number; shortest: number; longest: number; total: number };

/** Holding periods of closed trades in calendar days. */
export function holding(trades: BacktestTrade[]): Holding | null {
  const days = trades.filter((t) => !t.is_open).map((t) => t.days_held);
  if (!days.length) return null;
  const total = days.reduce((a, b) => a + b, 0);
  return { avg: Math.round(total / days.length), shortest: Math.min(...days), longest: Math.max(...days), total };
}

export type ChargeKey = Exclude<keyof ChargesBreakdown, "total">;

/** What each charge is and how it is worked out (current rates; older trades use older rates). */
export const CHARGE_INFO: Record<ChargeKey, { label: string; who: string; how: string }> = {
  brokerage: {
    label: "Brokerage",
    who: "Your broker",
    how: "Per executed order, from the broker plan. Angel One: delivery ₹20 or 0.1% of the order value, whichever is lower (minimum ₹2); intraday ₹20 or 0.03%.",
  },
  stt: {
    label: "STT (Securities Transaction Tax)",
    who: "Government",
    how: "Delivery: 0.1% on both buy and sell. Intraday: 0.025% on the sell side only. Rounded to the rupee.",
  },
  exchange: {
    label: "Exchange transaction charge",
    who: "NSE",
    how: "0.00297% of the order value on both sides (0.00325% before October 2024).",
  },
  sebi: {
    label: "SEBI turnover fee",
    who: "SEBI (market regulator)",
    how: "₹10 per crore of order value (0.0001%) on both sides.",
  },
  stamp: {
    label: "Stamp duty",
    who: "State government",
    how: "On the buy side only: 0.015% for delivery, 0.003% for intraday. Rounded to the rupee.",
  },
  gst: {
    label: "GST",
    who: "Government",
    how: "18% on brokerage + exchange charge + SEBI fee + DP charge (not on STT or stamp duty).",
  },
  dp: {
    label: "DP charges",
    who: "Depository (CDSL) via the broker",
    how: "When delivery shares leave your demat on a sell: a flat amount per stock per day (Angel One ₹20), whatever the quantity.",
  },
};

export const CHARGE_KEYS = Object.keys(CHARGE_INFO) as ChargeKey[];

const LAST_KEY = "tl.backtest.last.v1";

/** Keep the last result so the chart can open in its own browser tab. */
export function saveLast(r: BacktestResult): void {
  try {
    localStorage.setItem(LAST_KEY, JSON.stringify(r));
  } catch {
    // storage blocked or full: the chart tab will say so
  }
}

export function loadLast(): BacktestResult | null {
  try {
    const raw = localStorage.getItem(LAST_KEY);
    return raw ? (JSON.parse(raw) as BacktestResult) : null;
  } catch {
    return null;
  }
}

/** The strategy's own stop / target / trailing that this run did not use, as text; null if none. */
export function unusedSuggestions(r: Pick<BacktestResult, "strategy" | "settings">): string | null {
  const s = r.strategy;
  const used = r.settings as Record<string, unknown>;
  const parts = [
    s.stop_loss && !used.stop_loss ? `stop-loss ${stopText(s.stop_loss)}` : null,
    s.target && !used.target ? `target ${stopText(s.target)}` : null,
    s.trailing && !used.trailing ? `trailing ${trailText(s.trailing)}` : null,
    s.breakeven && !used.breakeven ? `breakeven at +${s.breakeven.trigger_pct}%` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(", ") : null;
}
