/** Typed client for our /api. All prices arrive as exact decimal strings. */
import type { DeliveryData } from "@/lib/delivery";
import type { FnoDataHealth } from "@/lib/fno/data";
import type { FnoChart, LiveSnapshot, PrevOi } from "@/lib/fno/live";
import type { FnoLevels } from "@/lib/fno/levels";
import type { SimDays, SimPayload } from "@/lib/fno/sim";
import type { BtTrade, SimCall, StrategyCard } from "@/lib/fno/strategies";
import type { FnoCalls, FnoHistory, FnoNote, FnoRules, FnoSummary, FnoTrip } from "@/lib/fno/book";
import type {
  FnoExits,
  FnoOrderRequest,
  FnoPaper,
  FnoPlaced,
  FnoProduct,
  FnoTrades,
} from "@/lib/fno/paper";
import type {
  BacktestOptions,
  BacktestRequest,
  BacktestResult,
  IndicatorSpec,
  BrokerProfile,
  MembersAt,
  MultiRequest,
  MultiResponse,
  RunDetail,
  RunItem,
  RunPatch,
  ScanRequest,
  ScanResponse,
  Strategy,
} from "@/lib/backtest/types";
import type { BoardResponse, BoardSide } from "@/lib/board/types";
import type { Drawing } from "@/lib/drawings/types";
import type {
  JournalChange,
  JournalEntry,
  PickRequest,
} from "@/lib/journal/types";
import type { JDay, JWeek, PatternJournal } from "@/lib/journal/patterns";
import type {
  LivePatterns,
  PatternInfo,
  PatternMark,
  PatternRun,
  PatternSetup,
  StockEdges,
} from "@/lib/patterns/types";
import type { Movers, Universe } from "@/lib/movers";
import type {
  AlertKind,
  Analysis,
  AutoSettings,
  MtfInfo,
  OrderChanges,
  TelegramLink,
  TelegramStatus,
  OrderRequest,
  PaperFill,
  PaperOrder,
  Preview,
  Product,
  Snapshot,
} from "@/lib/paper/types";

export const NETWORK_MESSAGE = "Could not reach Trade-Lab, so nothing was sent. Check your internet and try again.";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
  }
}

/** Fired on window when Angel refuses the user's SmartAPI key; detail = the message. */
export const KEY_REFUSED_EVENT = "tl:key-refused";

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch (e) {
    // the browser could not reach the server at all (Safari says "Load failed", Chrome
    // "Failed to fetch"): nothing was done there
    if (e instanceof TypeError) throw new ApiError(NETWORK_MESSAGE, 0, "network");
    throw e;
  }
  if (!res.ok) {
    let message = "Something went wrong. Please try again.";
    let code = "error";
    try {
      const body = (await res.json()) as {
        error?: { message?: string; code?: string };
      };
      message = body.error?.message ?? message;
      code = body.error?.code ?? code;
    } catch {}
    if (code === "api_key_invalid" && typeof window !== "undefined")
      window.dispatchEvent(new CustomEvent(KEY_REFUSED_EVENT, { detail: message }));
    throw new ApiError(message, res.status, code);
  }
  return (await res.json()) as T;
}

export type PostTag = "Idea" | "Pattern" | "Note" | "Market";
export const POST_TAGS: PostTag[] = ["Market", "Idea", "Pattern", "Note"];
export type Post = { id: number; tag: PostTag; title: string; body: string; author: string; mine: boolean; created_at: string; edited: boolean };
export type PostIn = { tag: PostTag; title: string; body: string };

export type Kind = "EQ" | "INDEX";
export type Instrument = {
  symbol: string;
  name: string;
  kind: Kind;
  industry: string;
};
export type InstrumentDetail = Instrument & {
  indices: string[];
  cached: boolean;
};
export type IndexInfo = {
  symbol: string;
  name: string;
  kind: "broad" | "sector";
  members: number;
};

export type Quote = Instrument & {
  /** Angel token on NSE (for live ticks) */
  token: string;
  ltp: string;
  open: string;
  high: string;
  low: string;
  prev_close: string;
  change: string;
  change_pct: string;
};
export type QuotesResponse = { quotes: Quote[]; time_ist: string };

/** Every charge on one paper trade, as decimal strings. */
export type ChargeParts = {
  brokerage: string;
  stt: string;
  exchange: string;
  sebi: string;
  stamp: string;
  dp: string;
  gst: string;
  total: string;
};

export type Interval = "5m" | "15m" | "1h" | "2h" | "4h" | "1d" | "1w" | "1mo";
export type Range =
  "1d" | "1w" | "1m" | "3m" | "6m" | "1y" | "3y" | "5y" | "all";
export type ApiCandle = {
  t: number;
  o: string;
  h: string;
  l: string;
  c: string;
  v: number;
};
export type CandlesResponse = {
  symbol: string;
  name: string;
  interval: Interval;
  range: Range;
  candles: ApiCandle[];
};

export type HeatCell = {
  symbol: string;
  name: string;
  industry: string;
  token: string;
  ltp: string;
  prev_close: string;
  change_pct: string;
  weight: number;
  approx: boolean;
};

export type Overview = {
  indices: Quote[];
  gainers: Quote[];
  losers: Quote[];
  heatmap: HeatCell[];
  weights_as_of: string | null;
  weights_source: string;
  time_ist: string;
};

export type Watchlist = { id: number; name: string; symbols: string[] };

const q = encodeURIComponent;

function json(method: string, body: unknown): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

export const endpoints = {
  search: (text: string) => api<Instrument[]>(`/api/search?q=${q(text)}`),
  instrument: (symbol: string) =>
    api<InstrumentDetail>(`/api/instruments/${q(symbol)}`),
  indices: () => api<IndexInfo[]>("/api/indices"),
  members: (index: string) =>
    api<Instrument[]>(`/api/indices/${q(index)}/members`),
  quotes: (symbols: string[]) =>
    api<QuotesResponse>(`/api/quotes?symbols=${q(symbols.join(","))}`),
  candles: (symbol: string, interval: Interval, range: Range) =>
    api<CandlesResponse>(
      `/api/candles?symbol=${q(symbol)}&interval=${interval}&range=${range}`,
    ),
  delivery: (symbol: string) =>
    api<DeliveryData>(`/api/delivery?symbol=${q(symbol)}`),
  overview: () => api<Overview>("/api/market/overview"),
  posts: () => api<Post[]>("/api/posts"),
  createPost: (body: PostIn) => api<Post>("/api/posts", json("POST", body)),
  editPost: (id: number, body: PostIn) => api<Post>(`/api/posts/${id}`, json("PUT", body)),
  deletePost: (id: number) =>
    fetch(`/api/posts/${id}`, { method: "DELETE" }).then((r) => {
      if (!r.ok) throw new ApiError("Could not delete the post.", r.status, "error");
    }),
  watchlists: () => api<Watchlist[]>("/api/watchlists"),
  createWatchlist: (name: string) =>
    api<Watchlist>("/api/watchlists", json("POST", { name })),
  renameWatchlist: (id: number, name: string) =>
    api<Watchlist>(`/api/watchlists/${id}`, json("PATCH", { name })),
  deleteWatchlist: (id: number) =>
    fetch(`/api/watchlists/${id}`, { method: "DELETE" }).then((r) => {
      if (!r.ok)
        throw new ApiError(
          "Could not delete the watchlist.",
          r.status,
          "error",
        );
    }),
  addToWatchlist: (id: number, symbol: string) =>
    api<Watchlist>(`/api/watchlists/${id}/items`, json("POST", { symbol })),
  removeFromWatchlist: (id: number, symbol: string) =>
    api<Watchlist>(`/api/watchlists/${id}/items/${q(symbol)}`, {
      method: "DELETE",
    }),
  reorderWatchlist: (id: number, symbols: string[]) =>
    api<Watchlist>(`/api/watchlists/${id}/items`, json("PUT", { symbols })),
  drawings: (symbol: string) =>
    api<{ items: Drawing[] }>(`/api/drawings/${q(symbol)}`),
  saveDrawings: (symbol: string, items: Drawing[]) =>
    api<{ items: Drawing[] }>(
      `/api/drawings/${q(symbol)}`,
      json("PUT", { items }),
    ),
  recent: () => api<string[]>("/api/recent"),
  addRecent: (symbol: string) =>
    api<string[]>("/api/recent", json("POST", { symbol })),
  strategies: () => api<Strategy[]>("/api/strategies/defaults"),
  system: () => api<SystemStatus>("/api/system/status"),
  fnoDataHealth: () => api<FnoDataHealth>("/api/fno/data-health"),
  fnoLive: (
    p: { expiry?: string; around?: number; depth?: string },
    signal?: AbortSignal,
  ) => {
    const qs = new URLSearchParams();
    if (p.expiry) qs.set("expiry", p.expiry);
    if (p.around) qs.set("around", String(p.around));
    if (p.depth) qs.set("depth", p.depth);
    return api<LiveSnapshot>(`/api/fno/live?${qs}`, { signal });
  },
  liveTicket: () =>
    api<{ url: string; ticket: string; expires_at: string }>(
      "/api/live/ticket",
      { method: "POST" },
    ),
  fnoPrevOi: (expiry: string) =>
    api<PrevOi>(`/api/fno/oi-prev?expiry=${expiry}`),
  fnoChart: (contract: string) =>
    api<FnoChart>(`/api/fno/chart?contract=${q(contract)}`),
  fnoLevels: (vix: string | null) =>
    api<FnoLevels>(`/api/fno/levels${vix ? `?vix=${q(vix)}` : ""}`),
  fnoPaperSync: () => api<FnoPaper>("/api/fno/paper/sync", { method: "POST" }),
  fnoPaperPlace: (req: FnoOrderRequest) =>
    api<FnoPlaced>("/api/fno/paper/orders", json("POST", req)),
  fnoPaperCancel: (id: number) =>
    api<FnoPaper>(`/api/fno/paper/orders/${id}`, { method: "DELETE" }),
  fnoPaperConvert: (token: string) => api<FnoPaper>("/api/fno/paper/convert", json("POST", { token })),
  fnoPaperExit: (token: string, product: FnoProduct) =>
    api<FnoPlaced>("/api/fno/paper/exit", json("POST", { token, product })),
  fnoPaperTrades: (contract: string, product: FnoProduct) =>
    api<FnoTrades>(
      `/api/fno/paper/trades?contract=${q(contract)}&product=${q(product)}`,
    ),
  fnoPaperExits: (body: FnoExits) =>
    api<FnoPaper>("/api/fno/paper/exits", json("POST", body)),
  fnoPaperModify: (id: number, price: string | null) =>
    api<FnoPlaced>(
      `/api/fno/paper/orders/${id}`,
      json("PATCH", price === null ? {} : { price }),
    ),
  fnoSimDays: () => api<SimDays>("/api/fno/sim/days"),
  fnoSimDay: (day: string, v: string) =>
    api<SimPayload>(`/api/fno/sim/day?date=${q(day)}&v=${q(v)}`),
  fnoSimSync: (ts: number | null) =>
    api<FnoSimPaper>(
      "/api/fno/sim/sync",
      json("POST", ts === null ? {} : { ts }),
    ),
  fnoSimStart: (day: string) =>
    api<FnoSimPaper>("/api/fno/sim/start", json("POST", { day })),
  fnoSimReset: () => api<FnoSimPaper>("/api/fno/sim/reset", { method: "POST" }),
  fnoSimCalls: (day: string) =>
    api<{ day: string; calls: SimCall[] }>(`/api/fno/sim/calls?date=${q(day)}`),
  fnoStrategies: () => api<{ items: StrategyCard[]; owner: boolean }>("/api/fno/strategies"),
  fnoStrategyAlerts: (key: string, on: boolean) =>
    api<FnoCalls>(`/api/fno/strategies/${q(key)}/alerts`, json("POST", { on })),
  fnoTesting: (strategy: string | null, on: boolean) =>
    api<{ off: string[] }>("/api/fno/calls/testing", json("POST", { strategy, on })),
  fnoPaperSummary: () => api<FnoSummary>("/api/fno/paper/summary"),
  fnoKeepTrading: (on: boolean) => api<FnoRules>("/api/fno/paper/keep-trading", json("PUT", { on })),
  fnoJournal: () => api<{ trips: FnoTrip[] }>("/api/fno/paper/journal"),
  fnoSaveNote: (orderId: number, note: FnoNote) =>
    api<FnoNote>(`/api/fno/paper/journal/${orderId}`, json("PUT", note)),
  fnoCalls: () => api<FnoCalls>("/api/fno/calls"),
  fnoCallsHistory: (from: string, to: string) => api<FnoHistory>(`/api/fno/calls/history?from=${from}&to=${to}`),
  fnoTakeCall: (id: number, lots?: number) => api<{ order_id: number }>(`/api/fno/calls/${id}/take`, json("POST", { lots: lots ?? null })),
  fnoTakeWatch: (id: number, lots?: number) => api<{ order_id: number }>(`/api/fno/calls/watch/${id}/take`, json("POST", { lots: lots ?? null })),
  fnoPauseCalls: (on: boolean) => api<FnoCalls>("/api/fno/calls/pause", json("POST", { on })),
  fnoShadow: (on: boolean) => api<FnoCalls>("/api/fno/calls/shadow", json("POST", { on })),
  fnoCallAuto: (strategy: string, on: boolean) => api<FnoCalls>("/api/fno/calls/auto", json("POST", { strategy, on })),
  fnoStrategyTrades: (key: string) =>
    api<{ key: string; trades: BtTrade[] }>(`/api/fno/strategies/${q(key)}/trades`),
  backtestOptions: () => api<BacktestOptions>("/api/backtests/options"),
  indicators: () => api<IndicatorSpec[]>("/api/strategies/indicators"),
  runBacktest: (req: BacktestRequest) =>
    api<BacktestResult>("/api/backtests", json("POST", req)),
  scanBatch: (req: ScanRequest) =>
    api<ScanResponse>("/api/backtests/scan", json("POST", req)),
  membersAt: (index: string, day: string) =>
    api<MembersAt>(`/api/indices/${q(index)}/members-at?day=${day}`),
  journal: () => api<JournalEntry[]>("/api/journal"),
  addPick: (p: PickRequest) =>
    api<JournalEntry>("/api/journal", json("POST", p)),
  journalChanges: () => api<JournalChange[]>("/api/journal/changes"),
  addJournalChange: (c: Omit<JournalChange, "id" | "created_at">) =>
    api<JournalChange>("/api/journal/changes", json("POST", c)),
  board: (side: BoardSide, day?: string) =>
    api<BoardResponse>(`/api/board?side=${side}${day ? `&day=${day}` : ""}`),
  multiBatch: (req: MultiRequest) =>
    api<MultiResponse>("/api/backtests/multi", json("POST", req)),
  runs: (saved: boolean) =>
    api<RunItem[]>(`/api/backtests/runs?saved=${saved}`),
  run: (id: number) => api<RunDetail>(`/api/backtests/runs/${id}`),
  patchRun: (id: number, patch: RunPatch) =>
    api<RunItem>(`/api/backtests/runs/${id}`, json("PATCH", patch)),
  deleteRun: (id: number) =>
    fetch(`/api/backtests/runs/${id}`, { method: "DELETE" }).then((r) => {
      if (!r.ok)
        throw new ApiError("Could not delete the run.", r.status, "error");
    }),
  paperSync: () => api<Snapshot>("/api/paper/sync", { method: "POST" }),
  paperPreview: (req: OrderRequest) =>
    api<Preview>("/api/paper/preview", json("POST", req)),
  paperPlace: (req: OrderRequest) =>
    api<PaperOrder>("/api/paper/orders", json("POST", req)),
  paperModify: (id: number, ch: OrderChanges) =>
    api<PaperOrder>(`/api/paper/orders/${id}`, json("PATCH", ch)),
  paperCancel: (id: number) =>
    api<PaperOrder>(`/api/paper/orders/${id}`, { method: "DELETE" }),
  paperExit: (symbol: string, product: Product) =>
    api<PaperOrder>("/api/paper/exit", json("POST", { symbol, product })),
  paperReset: () =>
    api<{ opening: string; resets: number }>("/api/paper/reset", {
      method: "POST",
    }),
  paperAnalysis: () => api<Analysis>("/api/paper/analysis"),
  paperCharges: (body: {
    product: Product;
    side: "buy" | "sell";
    qty: number;
    price: string;
    day?: string;
  }) => api<ChargeParts>("/api/paper/charges", json("POST", body)),
  patterns: () => api<PatternInfo[]>("/api/patterns"),
  patternsLive: () => api<LivePatterns>("/api/patterns/live"),
  movers: (universe: Universe) =>
    api<Movers>(`/api/market/movers?universe=${universe}`),
  patternJournal: () => api<PatternJournal>("/api/journal/patterns"),
  patternJournalWeek: (code: string, monday?: string | null) =>
    api<JWeek>(
      `/api/journal/patterns/week?code=${q(code)}${monday ? `&monday=${q(monday)}` : ""}`,
    ),
  patternJournalDays: (id: number, code: string) =>
    api<JDay[]>(`/api/journal/patterns/${id}/days?code=${q(code)}`),
  patternEdges: (symbol: string) =>
    api<StockEdges>(`/api/patterns/edges?symbol=${q(symbol)}`),
  patternMarks: (symbol: string, interval = "1d") =>
    api<PatternMark[]>(
      `/api/patterns/marks?symbol=${q(symbol)}&interval=${q(interval)}`,
    ),
  patternBacktest: (body: PatternSetup) =>
    api<PatternRun>("/api/patterns/backtest", json("POST", body)),
  telegram: () => api<TelegramStatus>("/api/telegram"),
  telegramLink: () =>
    api<TelegramLink>("/api/telegram/link", { method: "POST" }),
  telegramAlerts: (alerts: AlertKind[]) =>
    api<TelegramStatus>("/api/telegram", json("PATCH", { alerts })),
  telegramUnlink: () =>
    api<TelegramStatus>("/api/telegram", { method: "DELETE" }),
  paperAuto: () => api<AutoSettings>("/api/paper/auto"),
  paperAutoSave: (body: {
    enabled: boolean;
    strategies: string[];
    universe: string;
    per_trade: string;
  }) => api<AutoSettings>("/api/paper/auto", json("PUT", body)),
  paperAutoKill: () =>
    api<AutoSettings>("/api/paper/auto/kill", { method: "POST" }),
  paperMtf: (symbol: string) => api<MtfInfo>(`/api/paper/mtf/${q(symbol)}`),
  paperTrades: (before?: number) =>
    api<PaperFill[]>(`/api/paper/trades${before ? `?before=${before}` : ""}`),
  saveBrokerProfile: (p: Omit<BrokerProfile, "id">) =>
    api<BrokerProfile>("/api/backtests/broker-profile", json("PUT", p)),
  deleteBrokerProfile: () =>
    fetch("/api/backtests/broker-profile", { method: "DELETE" }).then((r) => {
      if (!r.ok)
        throw new ApiError(
          "Could not remove your broker charges.",
          r.status,
          "error",
        );
    }),
};

export type SystemStatus = {
  db_mb: number;
  limit_mb: number;
  free_mb: number;
  keep_free_mb: number;
  ok: boolean;
  view_only: boolean;
  cached_stocks: number;
  areas: { name: string; used_mb: number; budget_mb: number }[];
  datasets: { name: string; as_of: string; stale: boolean }[];
  verified: {
    key: string;
    name: string;
    verified_on: string;
    days: number;
    max_age_days: number;
    due: boolean;
    check: string;
  }[];
};

/** Where a symbol lives in the app. */
export function hrefFor(i: { symbol: string; kind: Kind }): string {
  return i.kind === "INDEX" ? `/index/${i.symbol}` : `/stock/${i.symbol}`;
}

// ---------- F&O wallets: paper (live market) and simulator (a replayed day) ----------

export type FnoSimPaper = FnoPaper & {
  sim_day: string | null;
  clock_ts: number | null;
};

/** What the F&O screens need from a wallet; the simulator one sends its clock with each call. */
export type FnoPaperClient = {
  key: readonly string[];
  sync: () => Promise<FnoPaper>;
  place: (req: FnoOrderRequest) => Promise<FnoPlaced>;
  cancel: (id: number) => Promise<FnoPaper>;
  exit: (token: string, product: FnoProduct) => Promise<FnoPlaced>;
  /** Simulator only: the paper wallet has no reset (owner, 2026-12-15). */
  reset?: () => Promise<FnoPaper>;
  trades: (token: string, product: FnoProduct) => Promise<FnoTrades>;
  exits: (body: FnoExits) => Promise<FnoPaper>;
  modify: (id: number, price: string | null) => Promise<FnoPlaced>;
  /** Hold an intraday position overnight (not in the simulator: one day only). */
  convert?: (token: string) => Promise<FnoPaper>;
};

export const PAPER_CLIENT: FnoPaperClient = {
  key: ["fno-paper"],
  sync: endpoints.fnoPaperSync,
  place: endpoints.fnoPaperPlace,
  cancel: endpoints.fnoPaperCancel,
  exit: endpoints.fnoPaperExit,
  trades: endpoints.fnoPaperTrades,
  exits: endpoints.fnoPaperExits,
  modify: endpoints.fnoPaperModify,
  convert: endpoints.fnoPaperConvert,
};

export const SIM_PAPER_KEY = ["fno-sim-paper"] as const;

/** The simulator wallet; `ts()` is the page's simulated time (whole epoch seconds). */
export function simPaperClient(ts: () => number): FnoPaperClient {
  return {
    key: SIM_PAPER_KEY,
    sync: () => endpoints.fnoSimSync(ts()),
    place: (req) =>
      api<FnoPlaced>(
        "/api/fno/sim/orders",
        json("POST", { ...req, product: "MIS", ts: ts() }),
      ),
    cancel: (id) =>
      api<FnoPaper>(`/api/fno/sim/orders/${id}?ts=${ts()}`, {
        method: "DELETE",
      }),
    exit: (token) =>
      api<FnoPlaced>(
        "/api/fno/sim/exit",
        json("POST", { token, product: "MIS", ts: ts() }),
      ),
    reset: endpoints.fnoSimReset,
    trades: (token) =>
      api<FnoTrades>(`/api/fno/sim/trades?contract=${q(token)}&ts=${ts()}`),
    exits: (body) =>
      api<FnoPaper>(
        "/api/fno/sim/exits",
        json("POST", { ...body, product: "MIS", ts: ts() }),
      ),
    modify: (id, price) =>
      api<FnoPlaced>(
        `/api/fno/sim/orders/${id}`,
        json("PATCH", price === null ? { ts: ts() } : { price, ts: ts() }),
      ),
  };
}
