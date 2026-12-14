/** Shapes of /api/paper. Money arrives as exact decimal strings. */

export type Side = "buy" | "sell";
export type Product = "CNC" | "MIS" | "MTF";
export type OrderKind = "MARKET" | "LIMIT" | "SL" | "SLM";
export type Role = "ENTRY" | "EXIT" | "TARGET" | "STOP" | "SQUAREOFF";
export type Status = "OPEN" | "TRIGGERED" | "FILLED" | "CANCELLED" | "REJECTED";

export type Funds = {
  opening: string;
  cash: string;
  blocked: string;
  available: string;
  intraday_margin: string;
  delivery_value: string;
  realized: string;
  charges: string;
  unrealized: string;
  day_pnl: string;
  total_pnl: string;
  equity: string;
  leverage: string;
  broker: string;
  resets: number;
  mtf_margin: string;
  mtf_funded: string;
  interest: string;
  mtf_leverage: string;
  mtf_rate: string;
  invested: string; // delivery shares at cost + own money in MTF
  current: string; // what that is worth now (MTF after interest)
};

/** Can this stock be bought with MTF, and at what leverage (100 / NSE margin %, at most 4x). */
export type MtfInfo = { eligible: boolean; leverage: string | null; margin: string | null; day: string | null };

export type MtfPosition = {
  symbol: string;
  /** Angel token on NSE (for live prices) */
  token: string;
  name?: string;
  qty: number;
  avg: string;
  ltp: string | null;
  invested: string;
  own: string;
  funded: string;
  value: string | null;
  interest: string;
  pnl: string;
  pnl_pct: string;
  day_change: string;
  days: number;
  leverage: string;
};

export type Position = {
  symbol: string;
  /** Angel token on NSE (for live prices) */
  token: string;
  name?: string;
  product: Product;
  qty: number;
  avg: string | null;
  ltp: string | null;
  realized: string;
  unrealized: string;
  pnl: string;
  pnl_pct: string | null;
};

export type Holding = {
  symbol: string;
  /** Angel token on NSE (for live prices) */
  token: string;
  name?: string;
  qty: number;
  avg: string;
  ltp: string | null;
  prev_close: string | null;
  invested: string;
  value: string | null;
  pnl: string;
  pnl_pct: string;
  day_change: string;
};

export type PaperOrder = {
  id: number;
  symbol: string;
  side: Side;
  product: Product;
  kind: OrderKind;
  role: Role;
  qty: number;
  price: string | null;
  trigger: string | null;
  target: string | null;
  stop: string | null;
  status: Status;
  reason: string;
  amo: boolean;
  parent_id: number | null;
  valid_day: string | null;
  fill_price: string | null;
  fill_ts: number | null;
  placed_at: string;
  source: string;
};

export type PaperFill = {
  id: number;
  order_id: number;
  symbol: string;
  side: Side;
  product: Product;
  qty: number;
  price: string;
  ts: number;
  day: string;
  charges: string;
};

export type Snapshot = {
  funds: Funds;
  positions: Position[];
  holdings: Holding[];
  mtf?: MtfPosition[];
  orders: PaperOrder[];
  trades: PaperFill[];
  new_fills: PaperFill[];
  market_open: boolean;
  time: number;
};

export type OrderRequest = {
  symbol: string;
  side: Side;
  product: Product;
  kind: OrderKind;
  qty: number;
  price?: string;
  trigger?: string;
  target?: string;
  stop?: string;
  source?: "manual" | "board" | "chart";
  journal_entry_id?: number;
};

export type OrderChanges = {
  qty?: number;
  kind?: OrderKind;
  price?: string;
  trigger?: string;
  target?: string;
  stop?: string;
  clear_target?: boolean;
  clear_stop?: boolean;
};

export type Preview = {
  ref_price: string;
  margin: string;
  charges: string;
  required: string;
  available: string;
  enough: boolean;
  amo: boolean;
  valid_day: string;
  leverage: string;
  funded?: string;
  interest_day?: string;
};

export type AnalysisPoint = { day: string; invested: string; value: string };
export type Returns = { xirr: string | null; absolute: string | null };
export type GroupStock = { symbol: string; name: string; qty: number; value: string; invested: string; pct: string };
export type Group = { name: string; stocks: number; value: string; invested: string; pct: string; items: GroupStock[] };
export type Tick = { ts: number; invested: string; value: string };
export type HarvestRow = { symbol: string; name: string; qty: number; short_loss: string; long_loss: string };

export type Analysis = {
  as_of: string | null;
  value: string;
  invested: string;
  pnl: string;
  pnl_pct: string;
  points: AnalysisPoint[];
  intraday: Tick[];
  days: number;
  portfolio: Returns;
  nifty: Returns;
  market_cap: Group[];
  sectors: Group[];
  assets: Group[];
  fy: string;
  stcg: string;
  ltcg: string;
  harvest: HarvestRow[];
  saving: string;
};

export type AlertKind = "fills" | "stops" | "board" | "patterns" | "auto" | "system";
export type TelegramStatus = {
  configured: boolean;
  bot: string | null;
  linked: boolean;
  alerts: AlertKind[];
  /** the alerts this user may pick (system warnings are owner-only) */
  kinds: AlertKind[];
};
export type TelegramLink = { code: string; url: string | null };

export type AutoSettings = {
  enabled: boolean;
  strategies: string[];
  universe: string;
  per_trade: string;
  last_run: string | null;
  last_note: string;
  available: { id: string; name: string; category: string }[];
  universes: string[];
};
