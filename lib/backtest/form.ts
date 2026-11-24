/** Backtest form state: defaults, validation and the request it sends. */

import type {
  Accuracy,
  BacktestOptions,
  BacktestRequest,
  Breakeven,
  Category,
  ExitReason,
  Period,
  SizingMode,
  Stop,
  Strategy,
  Timeframe,
  TrailKind,
  Trailing,
} from "@/lib/backtest/types";

export type Toggle<T> = { on: boolean; value: T; fromStrategy: boolean };

export type FormState = {
  strategyId: string;
  symbol: string;
  timeframe: Timeframe;
  period: Period;
  start: string;
  end: string;
  capital: string;
  sizingMode: SizingMode;
  sizingValue: string;
  compounding: boolean;
  broker: string;
  slippage: string;
  accuracy: Accuracy;
  sameBar: "path" | "conservative";
  stopLoss: Toggle<Stop>;
  target: Toggle<Stop>;
  trailing: Toggle<Trailing>;
  breakeven: Toggle<Breakeven>;
  cooldown: string;
  maxHold: string;
  trainTest: boolean;
  slab: string; // income tax slab % for intraday profits
};

export const CATEGORY_LABEL: Record<Category, string> = {
  trend: "Trend",
  momentum: "Momentum",
  mean_reversion: "Mean reversion",
  breakout: "Breakout",
  volume: "Volume",
  intraday: "Intraday",
  custom: "Custom",
};

export const REASON_LABEL: Record<ExitReason, string> = {
  SIGNAL: "Signal",
  SL: "Stop-loss",
  TARGET: "Target",
  TRAILING_SL: "Trailing SL",
  TIME: "Time exit",
  SQUAREOFF: "Square-off",
  END_OF_DATA: "Open",
};

export const SIZING_LABEL: Record<SizingMode, string> = {
  all_in: "100% of capital",
  fixed_qty: "Fixed quantity",
  fixed_amount: "Fixed ₹ amount",
  pct_capital: "% of capital",
  risk: "Risk-based (% risked)",
};

export const TRAIL_LABEL: Record<TrailKind, string> = {
  pct: "%",
  points: "Points",
  atr: "ATR × k",
  indicator_exit: "Close below MA",
  indicator_level: "Supertrend / PSAR line",
  step: "Step",
};

export const PERIOD_LABEL: Record<Period, string> = {
  "1Y": "1Y",
  "3Y": "3Y",
  "5Y": "5Y",
  "10Y": "10Y",
  "15Y": "15Y",
  max: "Max",
  custom: "Custom",
};

/** "4%", "₹10", "2 × ATR(14)"; null = off. */
export function stopText(s: Stop | null): string {
  if (!s) return "off";
  if (s.kind === "pct") return `${s.value}%`;
  if (s.kind === "points") return `₹${s.value}`;
  return `${s.value} × ATR(${s.atr_period ?? 14})`;
}

export function trailText(t: Trailing | null): string {
  if (!t) return "off";
  const from = t.activation_pct ? ` from +${t.activation_pct}%` : "";
  switch (t.kind) {
    case "pct":
      return `${t.value}%${from}`;
    case "points":
      return `₹${t.value}${from}`;
    case "atr":
      return `${t.value} × ATR(${t.atr_period})${from}`;
    case "indicator_exit":
      return `close below ${t.ma.toUpperCase()} ${t.period}`;
    case "indicator_level":
      return `${t.level === "psar" ? "PSAR" : "Supertrend"} line`;
    case "step":
      return `${TRAIL_LABEL.step} +${t.value}% → +${t.lift}%`;
  }
}

/** A fresh trailing rule of the given kind (switching kind in the form). */
export function trailOf(kind: TrailKind): Trailing {
  switch (kind) {
    case "pct":
      return { kind, value: 5 };
    case "points":
      return { kind, value: 10 };
    case "atr":
      return { kind, value: 3, atr_period: 14, activation_pct: 5 };
    case "indicator_exit":
      return { kind, ma: "ema", period: 20 };
    case "indicator_level":
      return { kind, level: "supertrend", period: 10, mult: 3 };
    case "step":
      return { kind, value: 5, lift: 2 };
  }
}

// risk starts off; ticking a box uses the strategy's own value when it has one
function pick<T>(own: T | null, fallback: T): Toggle<T> {
  return { on: false, value: own ?? fallback, fromStrategy: own !== null };
}

/** Risk fields for a strategy: all off, prefilled with its suggested values (else the form defaults). */
export function riskFor(strategy: Strategy, o: BacktestOptions) {
  return {
    stopLoss: pick(strategy.stop_loss, o.stop_loss),
    target: pick(strategy.target, o.target),
    trailing: pick(strategy.trailing, o.trailing),
    breakeven: pick(strategy.breakeven, o.breakeven),
  };
}

/** The strategy's suggested risk that the form has switched on with those values. */
export function withSuggestedRisk(f: FormState): FormState {
  const on = <T,>(t: Toggle<T>): Toggle<T> => (t.fromStrategy ? { ...t, on: true } : t);
  return { ...f, stopLoss: on(f.stopLoss), target: on(f.target), trailing: on(f.trailing), breakeven: on(f.breakeven) };
}

export function initialForm(strategy: Strategy, o: BacktestOptions, symbol = "RELIANCE"): FormState {
  return {
    strategyId: strategy.id,
    symbol,
    timeframe: strategy.timeframes[0],
    period: "5Y",
    start: "",
    end: "",
    capital: o.capital,
    sizingMode: "all_in",
    sizingValue: "100",
    compounding: false,
    broker: o.default_broker,
    slippage: o.slippage_pct,
    accuracy: "realistic",
    sameBar: "path",
    cooldown: "0",
    maxHold: "",
    trainTest: false,
    slab: "30",
    ...riskFor(strategy, o),
  };
}

/** Settings passed in the URL (from a scan row's "Open full report"); unknown values are ignored. */
export function fromParams(f: FormState, strategy: Strategy, p: URLSearchParams): FormState {
  const out = { ...f };
  const tf = p.get("timeframe") as Timeframe | null;
  if (tf && strategy.timeframes.includes(tf)) out.timeframe = tf;
  const period = p.get("period") as Period | null;
  if (period && period in PERIOD_LABEL) out.period = period;
  for (const [key, field] of [
    ["start", "start"],
    ["end", "end"],
    ["capital", "capital"],
    ["broker", "broker"],
    ["slippage", "slippage"],
    ["slab", "slab"],
  ] as const) {
    const v = p.get(key);
    if (v) out[field] = v;
  }
  if (p.get("train") === "1") out.trainTest = true;
  return out;
}

/** The form that produced a saved run (its stored request), so it can be changed and run again. */
export function formFromRequest(req: BacktestRequest, strategy: Strategy, o: BacktestOptions): FormState {
  const base = initialForm(strategy, o, req.symbol);
  const toggle = <T,>(t: Toggle<T>, v: T | null | undefined): Toggle<T> => (v ? { ...t, on: true, value: v } : { ...t, on: false });
  const broker = req.broker as string | { id?: string };
  return {
    ...base,
    timeframe: strategy.timeframes.includes(req.timeframe) ? req.timeframe : base.timeframe,
    period: req.period,
    start: req.start ? req.start.slice(0, 10) : "",
    end: req.end ? req.end.slice(0, 10) : "",
    capital: String(req.capital),
    sizingMode: req.sizing.mode,
    sizingValue: String(req.sizing.value),
    compounding: req.sizing.compounding,
    broker: typeof broker === "string" ? broker : broker.id === "my" ? "my" : base.broker,
    slippage: String(req.slippage_pct),
    accuracy: req.accuracy,
    sameBar: req.same_bar,
    cooldown: String(req.cooldown_bars ?? 0),
    maxHold: req.max_hold_bars ? String(req.max_hold_bars) : "",
    stopLoss: toggle(base.stopLoss, req.stop_loss),
    target: toggle(base.target, req.target),
    trailing: toggle(base.trailing, req.trailing),
    breakeven: toggle(base.breakeven, req.breakeven),
    trainTest: req.train_test,
    slab: String(req.slab_pct),
  };
}

/** Switching strategy keeps the user's money settings but takes the new strategy's risk defaults. */
export function withStrategy(f: FormState, strategy: Strategy, o: BacktestOptions): FormState {
  const timeframe = strategy.timeframes.includes(f.timeframe) ? f.timeframe : strategy.timeframes[0];
  return { ...f, strategyId: strategy.id, timeframe, ...riskFor(strategy, o) };
}

const isNum = (s: string) => s.trim() !== "" && Number.isFinite(Number(s));

/** First problem with the form, or null when it can be sent. */
export function validate(f: FormState): string | null {
  if (!f.symbol.trim()) return "Pick a stock.";
  if (!isNum(f.capital) || Number(f.capital) <= 0) return "Capital must be a positive amount.";
  if (!isNum(f.sizingValue) || Number(f.sizingValue) <= 0) return "Position size must be positive.";
  if ((f.sizingMode === "pct_capital" || f.sizingMode === "risk") && Number(f.sizingValue) > 100)
    return "Percent must be 100 or less.";
  if (f.sizingMode === "fixed_qty" && !Number.isInteger(Number(f.sizingValue))) return "Quantity must be a whole number.";
  if (f.sizingMode === "risk" && !f.stopLoss.on) return "Risk-based sizing needs a stop-loss.";
  if (!isNum(f.slippage) || Number(f.slippage) < 0 || Number(f.slippage) > 2) return "Slippage must be 0-2%.";
  if (f.period === "custom" && f.start && f.end && f.start > f.end) return "Start date must be before the end date.";
  if (f.cooldown && (!Number.isInteger(Number(f.cooldown)) || Number(f.cooldown) < 0)) return "Cooldown must be whole bars.";
  if (f.maxHold && (!Number.isInteger(Number(f.maxHold)) || Number(f.maxHold) < 1)) return "Max holding must be 1 bar or more.";
  if (!isNum(f.slab) || Number(f.slab) < 0 || Number(f.slab) > 50) return "Tax slab must be 0-50%.";
  return null;
}

export function toRequest(f: FormState): BacktestRequest {
  const custom = f.period === "custom";
  return {
    strategy_id: f.strategyId,
    symbol: f.symbol.trim().toUpperCase(),
    timeframe: f.timeframe,
    period: f.period,
    ...(custom && f.start ? { start: `${f.start}T00:00:00` } : {}),
    ...(custom && f.end ? { end: `${f.end}T00:00:00` } : {}),
    capital: f.capital,
    sizing: { mode: f.sizingMode, value: f.sizingMode === "all_in" ? "100" : f.sizingValue, compounding: f.compounding },
    broker: f.broker,
    slippage_pct: f.slippage,
    accuracy: f.accuracy,
    same_bar: f.sameBar,
    cooldown_bars: f.cooldown ? Number(f.cooldown) : 0,
    max_hold_bars: f.maxHold ? Number(f.maxHold) : null,
    // always explicit, so the server runs exactly what the form shows
    stop_loss: f.stopLoss.on ? f.stopLoss.value : null,
    target: f.target.on ? f.target.value : null,
    trailing: f.trailing.on ? f.trailing.value : null,
    breakeven: f.breakeven.on ? f.breakeven.value : null,
    train_test: f.trainTest,
    slab_pct: f.slab,
  };
}

/** Filter strategies by text (name, id, description) and category. */
export function filterStrategies(list: Strategy[], text: string, category: Category | "all"): Strategy[] {
  const q = text.trim().toLowerCase();
  return list.filter(
    (s) =>
      (category === "all" || s.category === category) &&
      (!q || s.name.toLowerCase().includes(q) || s.id.includes(q) || s.description.toLowerCase().includes(q)),
  );
}

/** Candle size to load for the trades chart. */
export const CHART_INTERVAL: Record<Timeframe, "1d" | "1w" | "1h" | "15m"> = { "1D": "1d", "1W": "1w", "1h": "1h", "15m": "15m" };
