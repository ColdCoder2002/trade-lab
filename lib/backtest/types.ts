/** Shapes of /api/backtests and /api/strategies (money and ratios arrive as decimal strings). */

export type Side = "long" | "short";
export type Timeframe = "1D" | "1W" | "1h" | "15m";
export type Period = "1Y" | "3Y" | "5Y" | "10Y" | "15Y" | "max" | "custom";
export type Category = "trend" | "momentum" | "mean_reversion" | "breakout" | "volume" | "intraday" | "custom";

export type Stop = { kind: "pct" | "points" | "atr"; value: number; atr_period?: number };
type TrailBase = { activation_pct?: number; basis?: "high" | "close" };
export type Trailing = TrailBase &
  (
    | { kind: "pct"; value: number }
    | { kind: "points"; value: number }
    | { kind: "atr"; value: number; atr_period: number }
    | { kind: "indicator_exit"; ma: "ema" | "sma"; period: number }
    | { kind: "indicator_level"; level: "supertrend" | "psar"; period: number; mult: number }
    | { kind: "step"; value: number; lift: number }
  );
export type TrailKind = Trailing["kind"];
export type Breakeven = { trigger_pct: number; plus_charges?: boolean };

export type PriceField = "open" | "high" | "low" | "close" | "volume" | "hl2" | "hlc3" | "ohlc4" | "time";
export type Source = Exclude<PriceField, "time">;
export type Operand =
  | { kind: "price"; field: PriceField; shift?: number; factor?: number }
  | { kind: "value"; value: number }
  | { kind: "ind"; name: string; params: Record<string, number>; output?: string; source?: Source; shift?: number; factor?: number };
export type Op = "gt" | "gte" | "lt" | "lte" | "crosses_above" | "crosses_below";
export type Compare = { op: Op; left: Operand; right: Operand };
/** A candlestick pattern completed on this candle (or within the last `within`). */
export type PatternRule = { pattern: string; within?: number };
export type Rule = Compare | { all: Rule[] } | { any: Rule[] } | { not: Rule } | PatternRule;

export type IndicatorSpec = {
  name: string;
  label: string;
  params: { name: string; default: number; lo: number; hi: number; integer: boolean }[];
  outputs: string[];
  uses_source: boolean;
  intraday_only: boolean;
};

export type Strategy = {
  id: string;
  name: string;
  description: string;
  details?: string;
  category: Category;
  side: "long" | "short";
  timeframes: Timeframe[];
  stop_loss: Stop | null;
  target: Stop | null;
  trailing: Trailing | null;
  breakeven: Breakeven | null;
  entry: Rule;
  exit: Rule;
};

export type SizingMode = "all_in" | "fixed_qty" | "fixed_amount" | "pct_capital" | "risk";
export type Accuracy = "fast" | "realistic" | "precise";

export type BacktestRequest = {
  strategy_id?: string;
  strategy?: Strategy;
  symbol: string;
  timeframe: Timeframe;
  period: Period;
  start?: string;
  end?: string;
  capital: string;
  sizing: { mode: SizingMode; value: string; compounding: boolean };
  broker: string;
  slippage_pct: string;
  accuracy: Accuracy;
  same_bar: "path" | "conservative";
  cooldown_bars: number;
  max_hold_bars: number | null;
  stop_loss: Stop | null;
  target: Stop | null;
  trailing: Trailing | null;
  breakeven: Breakeven | null;
  train_test: boolean;
  slab_pct: string;
};

export type BacktestOptions = {
  brokers: { id: string; name: string }[];
  default_broker: string;
  periods: Period[];
  timeframes: Timeframe[];
  capital: string;
  slippage_pct: string;
  stop_loss: Stop;
  target: Stop;
  trailing: Trailing;
  breakeven: Breakeven;
  my_broker: BrokerProfile | null;
};

/** Brokerage per executed order: `flat` rupees if set, else `pct` of the order value within [minimum, cap]. */
export type Brokerage = { pct: string; cap: string | null; minimum: string; flat: string | null };
export type BrokerProfile = { id: string; name: string; cnc: Brokerage; mis: Brokerage; dp_charge: string };

export type RunSummary = {
  return_pct: string;
  cagr_pct: string;
  max_drawdown_pct: string;
  trades: number;
  win_rate_pct: string;
  net_pnl: string;
  after_tax_return_pct: string;
  buy_hold_pct: string | null;
  start_t: number;
  end_t: number;
  capital: string;
};

export type RunItem = {
  id: number;
  symbol: string;
  strategy_id: string;
  strategy_name: string;
  timeframe: Timeframe;
  period: Period;
  saved: boolean;
  name: string;
  notes: string;
  tags: string[];
  summary: RunSummary;
  created_at: string;
  used_at: string;
  expires_at: string | null;
};

export type RunDetail = RunItem & { request: BacktestRequest & { strategy?: Strategy | null }; result: BacktestResult };
export type RunPatch = { saved?: boolean; name?: string; notes?: string; tags?: string[] };

export type ChargesBreakdown = {
  brokerage: string;
  stt: string;
  exchange: string;
  sebi: string;
  stamp: string;
  gst: string;
  dp: string;
  total: string;
};

export type Summary = {
  capital: string;
  final_equity: string;
  net_pnl: string;
  gross_pnl: string;
  charges: ChargesBreakdown;
  return_pct: string;
  gross_return_pct: string;
  cagr_pct: string;
  max_drawdown: string;
  max_drawdown_pct: string;
  sharpe: number;
  sortino: number;
  calmar: string | null;
  exposure_pct: string;
  stats: {
    trades: number;
    wins: number;
    losses: number;
    win_rate_pct: string;
    profit_factor: string | null;
    avg_win: string;
    avg_loss: string;
    expectancy: string;
    best: string;
    worst: string;
    longest_losing_streak: number;
    avg_bars_held: string;
  };
  ambiguous: number;
  resolved_by_intrabar: number;
  ambiguous_best: string;
  ambiguous_worst: string;
};

export type ExitReason = "SIGNAL" | "SL" | "TARGET" | "TRAILING_SL" | "TIME" | "SQUAREOFF" | "END_OF_DATA";

export type BacktestTrade = {
  side: "long" | "short";
  days_held: number;
  charges_detail: ChargesBreakdown;
  initial_stop: string | null;
  target: string | null;
  entry_reasons: string[];
  exit_reasons: string[];
  entry_t: number;
  entry_price: string;
  exit_t: number;
  exit_price: string;
  qty: number;
  exit_reason: ExitReason;
  gross_pnl: string;
  charges: string;
  net_pnl: string;
  pnl_pct: string;
  bars_held: number;
  is_open: boolean;
  ambiguous: boolean;
};

export type BacktestResult = {
  strategy: Strategy;
  symbol: string;
  name: string;
  timeframe: Timeframe;
  product: "CNC" | "MIS";
  period: Period;
  start_t: number;
  end_t: number;
  bars: number;
  settings: Record<string, unknown>;
  summary: Summary;
  buy_hold_pct: string | null;
  nifty_pct: string | null;
  trades: BacktestTrade[];
  equity: { t: number; equity: string; drawdown_pct: string }[];
  notes: { code: string; message: string }[];
  train: Summary | null;
  test: Summary | null;
  split_t: number | null;
  tax: TaxReport;
  run_id: number | null;
  saved: boolean;
  cached: boolean;
};

export type TaxYear = {
  fy: string;
  stcg: string;
  ltcg: string;
  speculative: string;
  losses_used: string;
  exemption_used: string;
  taxable_stcg: string;
  taxable_ltcg: string;
  taxable_speculative: string;
  tax_stcg: string;
  tax_ltcg: string;
  tax_speculative: string;
  cess: string;
  total: string;
  carry_forward: string;
  rates: string[];
};

export type TaxReport = {
  years: TaxYear[];
  total: string;
  slab_pct: string;
  after_tax_pnl: string;
  after_tax_return_pct: string;
};

export type ScanRequest = {
  symbol: string;
  timeframe: Timeframe;
  strategy_ids: string[];
  period: Period;
  start?: string;
  end?: string;
  capital: string;
  broker: string;
  slippage_pct: string;
  slab_pct: string;
};

export type ScanRow = {
  strategy_id: string;
  return_pct: string;
  cagr_pct: string;
  net_pnl: string;
  final_equity: string;
  max_drawdown_pct: string;
  sharpe: number;
  exposure_pct: string;
  trades: number;
  wins: number;
  losses: number;
  open_trades: number;
  win_rate_pct: string;
  profit_factor: string | null;
  expectancy: string;
  avg_win: string;
  avg_loss: string;
  best: string;
  worst: string;
  best_pct: string;
  worst_pct: string;
  charges: string;
  tax: string;
  after_tax_return_pct: string;
  hold: { avg_days: string; min_days: number; max_days: number; avg_bars: string; min_bars: number; max_bars: number };
  exit_reasons: Partial<Record<ExitReason, number>>;
  train_return_pct: string | null;
  test_return_pct: string | null;
  stop_loss: Stop | null;
  target: Stop | null;
  trailing: Trailing | null;
  breakeven: Breakeven | null;
};

export type ScanBuyHold = { return_pct: string; cagr_pct: string; max_drawdown_pct: string; final_equity: string };

export type ScanResponse = {
  symbol: string;
  name: string;
  timeframe: Timeframe;
  product: string;
  start_t: number;
  end_t: number;
  bars: number;
  buy_hold: ScanBuyHold | null;
  nifty_pct: string | null;
  rows: ScanRow[];
};

export type MultiRequest = {
  strategy_id: string;
  symbols: string[];
  timeframe: "1D" | "1W";
  period: Period;
  start?: string;
  end?: string;
  capital_per_stock: string;
  broker: string;
  slippage_pct: string;
  slab_pct: string;
  use_strategy_risk: boolean;
};

export type MultiTrade = { entry_t: number; exit_t: number; entry_price: string; exit_price: string; net_pnl: string; pnl_pct: string; exit_reason: ExitReason; is_open: boolean };

export type MultiStock = {
  symbol: string;
  name: string;
  industry: string;
  row: ScanRow;
  buy_hold_pct: string | null;
  start_t: number;
  end_t: number;
  price_min: string;
  price_max: string;
  splits: { t: number; ratio: string }[];
  equity: [number, number][];
  trades: MultiTrade[];
};

export type MembersAt = { dated: boolean; as_of: string | null; recorded_since: string | null; symbols: string[] };

export type MultiResponse = { stocks: MultiStock[]; skipped: { symbol: string; reason: string }[]; nifty: [number, number][] };
