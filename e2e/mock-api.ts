import type { Page, Request } from "@playwright/test";
import { fnoChart, fnoLevels, fnoLive, fnoPaperMock, fnoPrevOi } from "./fno-mock";
import { fnoBookMock } from "./fno-book-mock";
import { fnoSimMock, fnoStrategiesMock } from "./fno-sim-mock";

export type Me = { client_code: string; name: string };

export const OWNER: Me = { client_code: "OWNER1", name: "Test Owner" };

type Options = {
  /** Signed-in user at page load; null means guest. */
  user?: Me | null;
  /** Login reply: a user on success, or an error message. */
  login?: Me | { error: string; status: number; code?: string };
};

const INSTRUMENTS = [
  {
    symbol: "RELIANCE",
    name: "Reliance Industries Ltd.",
    kind: "EQ",
    industry: "Oil Gas",
  },
  {
    symbol: "TCS",
    name: "Tata Consultancy Services Ltd.",
    kind: "EQ",
    industry: "IT",
  },
  { symbol: "NIFTY50", name: "Nifty 50", kind: "INDEX", industry: "" },
  { symbol: "BANKNIFTY", name: "Nifty Bank", kind: "INDEX", industry: "" },
];

function quote(symbol: string, pct: number) {
  const i = INSTRUMENTS.find((x) => x.symbol === symbol) ?? INSTRUMENTS[0];
  const prev = 1000;
  const ltp = prev * (1 + pct / 100);
  return {
    ...i,
    token: String(1000 + INSTRUMENTS.indexOf(i)),
    ltp: ltp.toFixed(2),
    open: "1000.00",
    high: (ltp + 5).toFixed(2),
    low: "990.00",
    prev_close: "1000.00",
    change: (ltp - prev).toFixed(2),
    change_pct: pct.toFixed(2),
  };
}

function candles(n: number, stepSec: number) {
  const start = Math.floor(Date.UTC(2026, 0, 1) / 1000);
  return Array.from({ length: n }, (_, i) => {
    const c = 1000 + Math.sin(i / 5) * 30 + i;
    return {
      t: start + i * stepSec,
      o: (c - 2).toFixed(2),
      h: (c + 6).toFixed(2),
      l: (c - 6).toFixed(2),
      c: c.toFixed(2),
      v: 1000 + i,
    };
  });
}

const ema = (period: number) => ({
  kind: "ind",
  name: "ema",
  params: { period },
  output: "value",
  source: "close",
});
const rsi = {
  kind: "ind",
  name: "rsi",
  params: { period: 14 },
  output: "value",
  source: "close",
};

const STRATEGIES = [
  {
    id: "ema-20-50-cross",
    name: "EMA 20/50 crossover",
    description:
      "Buy when EMA 20 crosses above EMA 50; sell when it crosses below.",
    category: "trend",
    side: "long",
    timeframes: ["1D", "1W", "1h", "15m"],
    stop_loss: null,
    target: null,
    trailing: null,
    breakeven: null,
    details:
      "Idea: EMAs weight recent prices more.\nBuy: EMA 20 crosses above EMA 50.\nSell: EMA 20 crosses below EMA 50.\nGood for swing trends.",
    entry: { op: "crosses_above", left: ema(20), right: ema(50) },
    exit: { op: "crosses_below", left: ema(20), right: ema(50) },
  },
  {
    id: "rsi-30-70",
    name: "RSI 30/70 reversal",
    description:
      "Classic RSI: buy when RSI 14 rises back above 30; sell when it reaches 70.",
    category: "mean_reversion",
    side: "long",
    timeframes: ["1D", "1h"],
    stop_loss: { kind: "pct", value: 8, atr_period: 14 },
    target: null,
    trailing: null,
    breakeven: null,
    details:
      "Idea: RSI below 30 is oversold.\nBuy: RSI 14 rises back above 30.\nSell: RSI 14 reaches 70.\nWorks in ranges.",
    entry: {
      op: "crosses_above",
      left: rsi,
      right: { kind: "value", value: 30 },
    },
    exit: {
      op: "crosses_above",
      left: rsi,
      right: { kind: "value", value: 70 },
    },
  },
];

const INDICATORS = [
  {
    name: "ema",
    label: "EMA",
    params: [{ name: "period", default: 20, lo: 1, hi: 500, integer: true }],
    outputs: ["value"],
    uses_source: true,
    intraday_only: false,
  },
  {
    name: "rsi",
    label: "RSI",
    params: [{ name: "period", default: 14, lo: 1, hi: 200, integer: true }],
    outputs: ["value"],
    uses_source: true,
    intraday_only: false,
  },
  {
    name: "macd",
    label: "MACD",
    params: [
      { name: "fast", default: 12, lo: 1, hi: 200, integer: true },
      { name: "slow", default: 26, lo: 2, hi: 400, integer: true },
      { name: "signal", default: 9, lo: 1, hi: 200, integer: true },
    ],
    outputs: ["macd", "signal", "hist"],
    uses_source: true,
    intraday_only: false,
  },
];

const BACKTEST_OPTIONS = {
  brokers: [
    { id: "angel_one", name: "Angel One" },
    { id: "zerodha", name: "Zerodha" },
    { id: "groww", name: "Groww" },
    { id: "zero_delivery", name: "Zero delivery brokerage" },
  ],
  default_broker: "angel_one",
  periods: ["1Y", "3Y", "5Y", "10Y", "15Y", "max", "custom"],
  timeframes: ["1D", "1W", "1h", "15m"],
  capital: "100000",
  slippage_pct: "0.05",
  stop_loss: { kind: "pct", value: 4, atr_period: 14 },
  target: { kind: "pct", value: 10, atr_period: 14 },
  trailing: {
    kind: "atr",
    value: 3,
    atr_period: 14,
    activation_pct: 5,
    basis: "high",
  },
  breakeven: { trigger_pct: 3, plus_charges: false },
};

const CHARGES = {
  brokerage: "40.00",
  stt: "600",
  exchange: "30.00",
  sebi: "1.00",
  stamp: "75",
  gst: "12.50",
  dp: "20.00",
  total: "778.50",
};

function summary(ret: string) {
  return {
    capital: "1000000",
    final_equity: (1000000 * (1 + Number(ret) / 100)).toFixed(2),
    net_pnl: (10000 * Number(ret)).toFixed(2),
    gross_pnl: (10000 * Number(ret) + 1500).toFixed(2),
    charges: {
      brokerage: "80.00",
      stt: "1200",
      exchange: "60.00",
      sebi: "2.00",
      stamp: "150",
      gst: "25.00",
      dp: "40.00",
      total: "1557.00",
    },
    return_pct: ret,
    gross_return_pct: (Number(ret) + 0.15).toFixed(2),
    cagr_pct: "4.20",
    max_drawdown: "52000.00",
    max_drawdown_pct: "5.10",
    sharpe: 1.12,
    sortino: 1.6,
    calmar: "0.82",
    exposure_pct: "61.00",
    stats: {
      trades: 2,
      wins: 1,
      losses: 1,
      win_rate_pct: "50.00",
      profit_factor: "2.10",
      avg_win: "30000.00",
      avg_loss: "-14000.00",
      expectancy: "8000.00",
      best: "30000.00",
      worst: "-14000.00",
      longest_losing_streak: 1,
      avg_bars_held: "12.50",
    },
    ambiguous: 1,
    resolved_by_intrabar: 0,
    ambiguous_best: "30000.00",
    ambiguous_worst: "10000.00",
  };
}

function backtestResult(symbol: string, strategyId: string, custom?: unknown) {
  const start = Math.floor(Date.UTC(2026, 0, 1) / 1000);
  const day = 86400;
  const strategy =
    custom ?? STRATEGIES.find((s) => s.id === strategyId) ?? STRATEGIES[0];
  return {
    strategy,
    symbol,
    name: symbol,
    timeframe: "1D",
    product: "CNC",
    period: "5Y",
    start_t: start,
    end_t: start + 99 * day,
    bars: 100,
    settings: {},
    summary: summary("16.00"),
    buy_hold_pct: "12.50",
    nifty_pct: "8.00",
    trades: [
      {
        side: "long",
        entry_t: start + 10 * day,
        entry_price: "1010.00",
        exit_t: start + 30 * day,
        exit_price: "1040.00",
        qty: 990,
        exit_reason: "TARGET",
        gross_pnl: "29700.00",
        charges: "700.00",
        net_pnl: "29000.00",
        pnl_pct: "2.90",
        bars_held: 20,
        is_open: false,
        ambiguous: true,
        days_held: 20,
        charges_detail: CHARGES,
        initial_stop: "969.60",
        target: "1040.00",
        entry_reasons: [
          "Signal on the close of the previous candle; bought at this candle's open ₹1,010.00.",
          "RSI(14) crossed above 30 (28.3 -> 32.3; 30)",
        ],
        exit_reasons: ["Target ₹1,040.00 reached (3.0% from the buy price)."],
      },
      {
        side: "long",
        entry_t: start + 50 * day,
        entry_price: "1060.00",
        exit_t: start + 55 * day,
        exit_price: "1046.00",
        qty: 950,
        exit_reason: "SL",
        gross_pnl: "-13300.00",
        charges: "857.00",
        net_pnl: "-14157.00",
        pnl_pct: "-1.41",
        bars_held: 5,
        is_open: false,
        ambiguous: false,
        days_held: 5,
        charges_detail: CHARGES,
        initial_stop: "1050.00",
        target: null,
        entry_reasons: [
          "Signal on the close of the previous candle; bought at this candle's open ₹1,060.00.",
        ],
        exit_reasons: [
          "Opened at ₹1,046.00, beyond the stop-loss ₹1,050.00 (a gap): sold at the open.",
        ],
      },
    ],
    equity: Array.from({ length: 100 }, (_, i) => ({
      t: start + i * day,
      equity: (1000000 + i * 1600).toFixed(2),
      drawdown_pct: i % 20 === 5 ? "-2.00" : "0.00",
    })),
    notes: [
      {
        code: "ambiguous",
        message:
          "1 trade(s) hit stop and target in the same candle; net P&L could range from ₹10000.00 to ₹30000.00.",
      },
    ],
    train: summary("10.00"),
    test: summary("5.00"),
    split_t: start + 70 * day,
    tax: {
      years: [
        {
          fy: "2025-26",
          stcg: "14843.00",
          ltcg: "0.00",
          speculative: "0.00",
          losses_used: "14157.00",
          exemption_used: "0.00",
          taxable_stcg: "14843.00",
          taxable_ltcg: "0.00",
          taxable_speculative: "0.00",
          tax_stcg: "2968.60",
          tax_ltcg: "0.00",
          tax_speculative: "0.00",
          cess: "118.74",
          total: "3087.34",
          carry_forward: "0.00",
          rates: ["STCG 20%"],
        },
      ],
      total: "3087.34",
      slab_pct: "30",
      after_tax_pnl: "156912.66",
      after_tax_return_pct: "15.69",
    },
  };
}

/** Mocks every /api call so the UI can be tested without Angel or a DB. */
function scanRow(id: string, ret: number, trades: number) {
  return {
    strategy_id: id,
    return_pct: String(ret),
    cagr_pct: String(ret / 5),
    net_pnl: String(ret * 10000),
    final_equity: String(1000000 + ret * 10000),
    max_drawdown_pct: "12.5",
    sharpe: 0.8,
    exposure_pct: "40",
    trades,
    wins: Math.ceil(trades / 2),
    losses: Math.floor(trades / 2),
    open_trades: 0,
    win_rate_pct: "50",
    profit_factor: "1.4",
    expectancy: "1000",
    avg_win: "5000",
    avg_loss: "-3000",
    best: "25000",
    worst: "-12000",
    best_pct: "18.2",
    worst_pct: "-6.1",
    charges: "2400",
    tax: "8000",
    after_tax_return_pct: String(ret - 1),
    hold: {
      avg_days: "21",
      min_days: 2,
      max_days: 90,
      avg_bars: "15",
      min_bars: 2,
      max_bars: 63,
    },
    exit_reasons: { SIGNAL: Math.ceil(trades / 2), SL: Math.floor(trades / 2) },
    train_return_pct: String(ret / 2),
    test_return_pct: String(ret / 4),
    stop_loss: null,
    target: null,
    trailing: null,
    breakeven: null,
  };
}

function scanResult(timeframe: string, ids: string[]) {
  return {
    symbol: "RELIANCE",
    name: "Reliance Industries",
    timeframe,
    product: timeframe === "1h" || timeframe === "15m" ? "MIS" : "CNC",
    start_t: 1700000000,
    end_t: 1760000000,
    bars: 1240,
    buy_hold:
      timeframe === "1D"
        ? {
            return_pct: "15.98",
            cagr_pct: "3.01",
            max_drawdown_pct: "28.4",
            final_equity: "1159800",
          }
        : null,
    nifty_pct: "70.1",
    rows: ids.map((id) =>
      id === "rsi-30-70" ? scanRow(id, 42.5, 12) : scanRow(id, 8.25, 3),
    ),
  };
}

function multiResult(symbols: string[]) {
  const t0 = 1640995200; // 2022-01-01
  const week = 7 * 86400;
  const equity = Array.from(
    { length: 100 },
    (_, i) => [t0 + i * week, 1 + i * 0.004] as [number, number],
  );
  const trade = (a: number, b: number, pct: string) => ({
    entry_t: t0 + a * week,
    exit_t: t0 + b * week,
    entry_price: "100",
    exit_price: "110",
    net_pnl: "1000",
    pnl_pct: pct,
    exit_reason: "SIGNAL",
    is_open: false,
  });
  return {
    stocks: symbols
      .filter((s) => s === "RELIANCE")
      .map((s) => ({
        symbol: s,
        name: "Reliance Industries Ltd.",
        industry: "Oil Gas",
        row: scanRow("rsi-30-70", 39.6, 2),
        buy_hold_pct: "25.00",
        start_t: t0,
        end_t: t0 + 99 * week,
        price_min: "900",
        price_max: "1400",
        splits: [],
        equity,
        trades: [trade(2, 10, "20"), trade(30, 50, "16.33")],
      })),
    skipped: symbols
      .filter((s) => s !== "RELIANCE")
      .map((s) => ({
        symbol: s,
        reason: "not stored yet (open the stock once to download it)",
      })),
    nifty: Array.from({ length: 100 }, (_, i) => [
      t0 + i * week,
      1 + i * 0.002,
    ]),
  };
}

export async function mockApi(
  page: Page,
  opts: Options = {},
): Promise<Request[]> {
  let user = opts.user ?? null;
  let recent: string[] = [];
  let lists = [{ id: 1, name: "My watchlist", symbols: [] as string[] }];
  let drawings: unknown[] = [];
  let myBroker: Record<string, unknown> | null = null;
  type MockPost = { id: number; tag: string; title: string; body: string; author: string; mine: boolean; created_at: string; edited: boolean };
  let posts: MockPost[] = [
    { id: 1, tag: "Idea", title: "Metals look ready", body: "Hindalco and Tata Steel both held the 20-day line.", author: "Friend", mine: false, created_at: "2026-11-23T04:00:00Z", edited: false },
  ];
  const fnoPaper = fnoPaperMock();
  const fnoSim = fnoSimMock(() => fnoPaper.sync() as Record<string, unknown>);
  const fnoBook = fnoBookMock();
  type Run = {
    item: Record<string, unknown>;
    request: unknown;
    result: Record<string, unknown>;
  };
  const jEntry = (id: number, over: Record<string, unknown>) => ({
    id,
    source: "system",
    side: "bull",
    day: "2026-11-23",
    symbol: "RELIANCE",
    score: 82,
    strategies: ["rsi-30-70"],
    strategy_names: ["RSI 30/70 reversal"],
    reason: "",
    mood: "down",
    score_version: 2,
    rule_version: 1,
    signal_close: "1351.00",
    sl_pct: "5.00",
    target_pct: "10.00",
    entry_day: "2026-11-24",
    entry_price: "1355.00",
    cap: "large",
    bench: "NIFTY100",
    sector: "NIFTYENERGY",
    sector_mood: "up",
    atr_pct: "1.80",
    trail_pct: "5.40",
    r5: 320,
    r10: 610,
    r20: 1050,
    n5: 100,
    n10: 150,
    n20: 200,
    max_up: 1800,
    max_down: -150,
    exit_day: "2026-12-30",
    exit_price: "1580.00",
    exit_ret: 1660,
    exit_reason: "TRAIL",
    held: 26,
    status: "done",
    ...over,
  });
  const journal: Record<string, unknown>[] = [
    jEntry(1, {}),
    jEntry(2, {
      symbol: "TCS",
      score: 45,
      r5: -200,
      r10: -350,
      r20: -600,
      exit_ret: -500,
      exit_reason: "STOP",
      held: 4,
      mood: "up",
      cap: "large",
    }),
    jEntry(3, {
      symbol: "SBIN",
      side: "bear",
      score: 74,
      r5: -400,
      r10: null,
      r20: null,
      n5: 50,
      n10: null,
      n20: null,
      exit_day: null,
      exit_price: null,
      exit_ret: null,
      exit_reason: null,
      held: null,
      status: "open",
      cap: "small",
      bench: "NIFTY500",
      sector: "BANKNIFTY",
      sector_mood: "down",
    }),
  ];
  const changes: Record<string, unknown>[] = [];
  const runs: Run[] = [];
  type PaperOrder = Record<string, unknown> & {
    id: number;
    status: string;
    symbol: string;
    side: string;
    qty: number;
    product: string;
  };
  const paperOrders: PaperOrder[] = [];
  let paperQty = 0;
  let tcsHeld = 5;
  let mtfQty = 0;
  let auto = {
    enabled: false,
    strategies: [] as string[],
    universe: "NIFTY50",
    per_trade: "50000.00",
    last_run: null as string | null,
    last_note: "",
  };
  const paperFunds = (): Record<string, unknown> => ({
    opening: "1000000.00",
    cash: "1000000.00",
    blocked: "0.00",
    available: (1000000 - paperQty * 204).toFixed(2),
    intraday_margin: (paperQty * 204).toFixed(2),
    delivery_value: "0.00",
    realized: "0.00",
    charges: "1.50",
    unrealized: (paperQty * 1).toFixed(2),
    day_pnl: (paperQty * 1 - 1.5).toFixed(2),
    total_pnl: (paperQty * 1 - 1.5).toFixed(2),
    equity: (1000000 + paperQty * 1 - 1.5).toFixed(2),
    leverage: "5",
    broker: "angel_one",
    resets: 0,
    mtf_margin: (mtfQty * 255).toFixed(2),
    mtf_funded: (mtfQty * 765).toFixed(2),
    interest: (mtfQty * 0.31).toFixed(2),
    mtf_leverage: "4",
    mtf_rate: "0.041",
    invested: (4500 + mtfQty * 255).toFixed(2),
    current: (4935 + mtfQty * 255).toFixed(2),
  });
  const calls: Request[] = [];
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    calls.push(req);
    const url = new URL(req.url());
    const path = url.pathname;
    const json = (status: number, body: unknown) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(body),
      });
    const time_ist = "2026-11-23T10:00:00+05:30";

    if (path === "/api/auth/me") {
      return user
        ? json(200, user)
        : json(401, { error: { code: "not_logged_in", message: "x" } });
    }
    if (path === "/api/auth/login") {
      const reply = opts.login ?? OWNER;
      if ("error" in reply)
        return json(reply.status, {
          error: { code: reply.code ?? "e", message: reply.error },
        });
      user = reply;
      return json(200, reply);
    }
    if (path === "/api/auth/logout") {
      user = null;
      return route.fulfill({ status: 204 });
    }
    if (!user)
      return json(401, {
        error: { code: "not_logged_in", message: "Please log in." },
      });

    if (path === "/api/market/overview") {
      return json(200, {
        indices: [quote("NIFTY50", 0.8), quote("BANKNIFTY", -0.4)],
        gainers: [quote("RELIANCE", 2.1)],
        losers: [quote("TCS", -1.3)],
        heatmap: [
          {
            symbol: "RELIANCE",
            name: "Reliance",
            industry: "Oil Gas",
            token: "1000",
            ltp: "1021.00",
            prev_close: "1000.00",
            change_pct: "2.10",
            weight: 60,
            approx: false,
          },
          {
            symbol: "TCS",
            name: "TCS",
            industry: "IT",
            token: "1001",
            ltp: "987.00",
            prev_close: "1000.00",
            change_pct: "-1.30",
            weight: 40,
            approx: true,
          },
        ],
        weights_as_of: "2026-09-30",
        weights_source: "test",
        time_ist,
      });
    }
    if (path === "/api/recent") {
      if (req.method() === "POST") {
        const { symbol } = req.postDataJSON() as { symbol: string };
        recent = [symbol, ...recent.filter((s) => s !== symbol)];
      }
      return json(200, recent);
    }
    if (path === "/api/quotes") {
      const syms = (url.searchParams.get("symbols") ?? "").split(",");
      return json(200, {
        quotes: syms.map((s, i) => quote(s, i % 2 ? -0.5 : 1.2)),
        time_ist,
      });
    }
    if (path === "/api/search") {
      const q = (url.searchParams.get("q") ?? "").toUpperCase();
      return json(
        200,
        INSTRUMENTS.filter(
          (i) => i.symbol.includes(q) || i.name.toUpperCase().includes(q),
        ),
      );
    }
    if (path.startsWith("/api/instruments/")) {
      const sym = decodeURIComponent(path.split("/").pop() ?? "");
      const i = INSTRUMENTS.find((x) => x.symbol === sym);
      return i
        ? json(200, {
            ...i,
            indices: i.kind === "EQ" ? ["NIFTY50"] : [],
            cached: true,
          })
        : json(404, {
            error: {
              code: "unknown_symbol",
              message: `Unknown symbol: ${sym}`,
            },
          });
    }
    if (path === "/api/candles") {
      const interval = url.searchParams.get("interval") ?? "1d";
      const range = url.searchParams.get("range") ?? "5y";
      const step =
        interval === "5m"
          ? 300
          : interval === "15m"
            ? 900
            : interval.endsWith("h")
              ? 3600
              : 86400;
      return json(200, {
        symbol: url.searchParams.get("symbol"),
        name: "Mock",
        interval: range === "1d" ? "5m" : interval,
        range,
        candles: candles(260, step),
      });
    }
    if (path === "/api/indices") {
      return json(200, [
        { symbol: "NIFTY50", name: "Nifty 50", kind: "broad", members: 2 },
        { symbol: "BANKNIFTY", name: "Nifty Bank", kind: "sector", members: 0 },
      ]);
    }
    if (path.startsWith("/api/indices/") && path.endsWith("/heatmap")) {
      return json(200, {
        index: "NIFTY50",
        cells: [
          {
            symbol: "RELIANCE",
            name: "Reliance",
            industry: "Oil Gas",
            token: "1000",
            ltp: "1021.00",
            prev_close: "1000.00",
            change_pct: "2.10",
            weight: 60,
            approx: false,
          },
          {
            symbol: "TCS",
            name: "TCS",
            industry: "IT",
            token: "1001",
            ltp: "987.00",
            prev_close: "1000.00",
            change_pct: "-1.30",
            weight: 40,
            approx: true,
          },
        ],
        weights_as_of: "2026-09-30",
        weights_source: "test",
        time_ist,
      });
    }
    if (path === "/api/watchlists") return json(200, lists);
    const item = path.match(/^\/api\/watchlists\/(\d+)\/items(?:\/(.+))?$/);
    if (item) {
      const id = Number(item[1]);
      lists = lists.map((l) => {
        if (l.id !== id) return l;
        if (req.method() === "POST") {
          const { symbol } = req.postDataJSON() as { symbol: string };
          return l.symbols.includes(symbol)
            ? l
            : { ...l, symbols: [...l.symbols, symbol] };
        }
        if (req.method() === "DELETE")
          return {
            ...l,
            symbols: l.symbols.filter(
              (x) => x !== decodeURIComponent(item[2] ?? ""),
            ),
          };
        return l;
      });
      return json(
        200,
        lists.find((l) => l.id === id),
      );
    }
    if (path.startsWith("/api/drawings/")) {
      if (req.method() === "PUT")
        drawings = (req.postDataJSON() as { items: unknown[] }).items;
      return json(200, { items: drawings });
    }
    if (path.startsWith("/api/indices/") && path.endsWith("/members-at")) {
      return json(200, {
        dated: false,
        as_of: null,
        recorded_since: null,
        symbols: ["RELIANCE", "TCS"],
      });
    }
    if (path.startsWith("/api/indices/") && path.endsWith("/members")) {
      return json(
        200,
        INSTRUMENTS.filter((i) => i.kind === "EQ"),
      );
    }
    if (path === "/api/strategies/defaults") return json(200, STRATEGIES);
    if (path === "/api/strategies/indicators") return json(200, INDICATORS);
    if (path === "/api/fno/live") return json(200, fnoLive(url));
    if (path === "/api/fno/oi-prev") return json(200, fnoPrevOi());
    if (path === "/api/fno/chart") return json(200, fnoChart(url));
    if (path === "/api/fno/levels") return json(200, fnoLevels());
    if (path === "/api/fno/sim/days") return json(200, fnoSim.days());
    if (path === "/api/fno/sim/day") return json(200, fnoSim.day());
    if (path === "/api/fno/sim/sync") return json(200, fnoSim.sync(req.postDataJSON() ?? {}));
    if (path === "/api/fno/sim/start") return json(200, fnoSim.start(req.postDataJSON()));
    if (path === "/api/fno/sim/reset") return json(200, fnoSim.reset());
    if (path === "/api/fno/sim/calls") return json(200, fnoStrategiesMock.calls());
    if (path === "/api/fno/paper/summary") return json(200, fnoBook.summary());
    if (path === "/api/fno/paper/journal") return json(200, fnoBook.journal());
    const note = path.match(/^\/api\/fno\/paper\/journal\/(\d+)$/);
    if (note) return json(200, fnoBook.saveNote(Number(note[1]), req.postDataJSON()));
    if (path === "/api/fno/calls") return json(200, fnoBook.calls());
    if (path === "/api/fno/calls/history") return json(200, fnoBook.history(url.searchParams.get("from") ?? "", url.searchParams.get("to") ?? ""));
    if (path === "/api/fno/calls/pause") return json(200, fnoBook.pause(req.postDataJSON().on));
    if (path === "/api/fno/calls/shadow") return json(200, fnoBook.shadow(req.postDataJSON().on));
    if (path === "/api/fno/calls/auto") {
      const b = req.postDataJSON();
      return json(200, fnoBook.setAuto(b.strategy, b.on));
    }
    const watch = path.match(/^\/api\/fno\/calls\/watch\/(\d+)\/take$/);
    if (watch) return json(200, fnoBook.takeWatch(Number(watch[1])));
    const take = path.match(/^\/api\/fno\/calls\/(\d+)\/take$/);
    if (take) return json(200, fnoBook.take(Number(take[1])));
    const flip = path.match(/^\/api\/fno\/strategies\/([a-z_]+)\/alerts$/);
    if (flip) return json(200, fnoBook.setAlert(flip[1], req.postDataJSON().on));
    if (path === "/api/fno/strategies") {
      const cards = fnoStrategiesMock.cards();
      return json(200, { ...cards, owner: true, items: cards.items.map((c) => ({ ...c, alerts: !!fnoBook.alerts[c.key] })) });
    }
    if (path.startsWith("/api/fno/strategies/")) return json(200, fnoStrategiesMock.trades());
    if (path === "/api/fno/paper/sync") return json(200, fnoPaper.sync());
    if (path === "/api/fno/paper/orders" && req.method() === "POST") return json(200, fnoPaper.place(req.postDataJSON()));
    if (path === "/api/fno/paper/exits") {
      const out = fnoPaper.exits(req.postDataJSON());
      return out ? json(200, out) : json(400, { error: { code: "order_rejected", message: "No open position in this option." } });
    }
    if (path === "/api/fno/paper/convert") {
      const out = fnoPaper.convert(req.postDataJSON());
      return out ? json(200, out) : json(400, { error: { code: "order_rejected", message: "No open intraday position in this option." } });
    }
    if (path === "/api/fno/paper/trades") return json(200, fnoPaper.trades(url.searchParams.get("contract") ?? "", url.searchParams.get("product") ?? "MIS"));
    const modify = path.match(/^\/api\/fno\/paper\/orders\/(\d+)$/);
    if (modify && req.method() === "PATCH") {
      const out = fnoPaper.modify(Number(modify[1]), req.postDataJSON());
      return out ? json(200, out) : json(400, { error: { code: "order_rejected", message: "This order is no longer pending." } });
    }
    if (path === "/api/fno/paper/exit") {
      const out = fnoPaper.exit(req.postDataJSON());
      return out ? json(200, out) : json(400, { error: { code: "order_rejected", message: "No open position in this option." } });
    }
    if (path === "/api/fno/data-health") {
      return json(200, {
        last_session: "2026-12-01",
        total_kb: 3480.5,
        series: [
          { name: "Nifty 50", interval: "5m", first: "2021-01-01", last: "2026-12-01", candles: 110250, kb: 900, stale: false },
          { name: "India VIX", interval: "1d", first: "2021-01-01", last: "2026-11-28", candles: 1470, kb: 20, stale: true },
          { name: "Nifty futures Dec 2026", interval: "1m", first: "2026-08-24", last: "2026-12-01", candles: 25705, kb: 209, stale: false },
        ],
        options: { contracts: 84, days: 3, first: "2026-11-27", last: "2026-12-01", kb: 210.4, stale: false },
        contracts: [
          {
            underlying: "Nifty 50",
            count: 2410,
            lot_size: 65,
            strike_step: "50.00",
            futures: ["2026-12-29", "2027-01-26"],
            option_expiries: ["2026-12-08", "2026-12-15"],
            updated: "2026-12-01",
            stale: false,
          },
        ],
      });
    }
    if (path === "/api/system/status") {
      return json(200, {
        db_mb: 61.2,
        limit_mb: 500,
        free_mb: 438.8,
        keep_free_mb: 100,
        ok: true,
        view_only: false,
        cached_stocks: 3,
        areas: [
          { name: "preload_candles", used_mb: 48.1, budget_mb: 60 },
          { name: "cached_candles", used_mb: 0.4, budget_mb: 80 },
        ],
        datasets: [
          { name: "Holiday calendar", as_of: "covers 2026", stale: false },
          { name: "Nifty 50 weights", as_of: "2026-11-18", stale: false },
        ],
        verified: [
          {
            key: "broker_charges",
            name: "Broker charges (Angel One, Zerodha, Groww)",
            verified_on: "2026-10-01",
            days: 41,
            max_age_days: 30,
            due: true,
            check: "Each broker's pricing page",
          },
          {
            key: "tax",
            name: "Income tax on trading",
            verified_on: "2026-11-24",
            days: 3,
            max_age_days: 120,
            due: false,
            check: "Union Budget",
          },
        ],
      });
    }
    if (path === "/api/backtests/options")
      return json(200, { ...BACKTEST_OPTIONS, my_broker: myBroker });
    if (path === "/api/backtests/broker-profile") {
      if (req.method() === "PUT")
        myBroker = { ...(req.postDataJSON() as object), id: "my" };
      if (req.method() === "DELETE") {
        myBroker = null;
        return route.fulfill({ status: 204 });
      }
      return json(200, myBroker);
    }
    if (path === "/api/backtests/runs") {
      const saved = url.searchParams.get("saved") !== "false";
      return json(
        200,
        runs.filter((r) => r.item.saved === saved).map((r) => r.item),
      );
    }
    const runMatch = path.match(/^\/api\/backtests\/runs\/(\d+)$/);
    if (runMatch) {
      const r = runs.find((x) => x.item.id === Number(runMatch[1]));
      if (!r)
        return json(404, {
          error: { code: "not_found", message: "Run not found." },
        });
      if (req.method() === "DELETE") {
        runs.splice(runs.indexOf(r), 1);
        return route.fulfill({ status: 204 });
      }
      if (req.method() === "PATCH") {
        const patch = req.postDataJSON() as Record<string, unknown>;
        Object.assign(
          r.item,
          patch,
          "saved" in patch
            ? { expires_at: patch.saved ? null : "2026-12-23T00:00:00Z" }
            : {},
        );
        r.result.saved = r.item.saved;
        return json(200, r.item);
      }
      return json(200, {
        ...r.item,
        request: r.request,
        result: { ...r.result, cached: true },
      });
    }
    if (path === "/api/paper/sync") {
      return json(200, {
        funds: paperFunds(),
        positions: paperQty
          ? [
              {
                symbol: "RELIANCE",
                product: "MIS",
                qty: paperQty,
                avg: "1020.00",
                ltp: "1021.00",
                realized: "0.00",
                unrealized: (paperQty * 1).toFixed(2),
                pnl: (paperQty * 1).toFixed(2),
                pnl_pct: "0.10",
              },
            ]
          : [],
        holdings: tcsHeld ? [
          {
            symbol: "TCS",
            qty: 5,
            avg: "900.00",
            ltp: "987.00",
            prev_close: "1000.00",
            invested: "4500.00",
            value: "4935.00",
            pnl: "435.00",
            pnl_pct: "9.67",
            day_change: "-65.00",
          },
        ] : [],
        mtf: mtfQty
          ? [
              {
                symbol: "RELIANCE",
                name: "Reliance Industries Ltd.",
                qty: mtfQty,
                avg: "1020.00",
                ltp: "1021.00",
                invested: (mtfQty * 1020).toFixed(2),
                own: (mtfQty * 255).toFixed(2),
                funded: (mtfQty * 765).toFixed(2),
                value: (mtfQty * 1021).toFixed(2),
                interest: (mtfQty * 0.31).toFixed(2),
                pnl: (mtfQty * 0.69).toFixed(2),
                pnl_pct: "0.27",
                day_change: (mtfQty * 1).toFixed(2),
                days: 1,
                leverage: "4.00",
              },
            ]
          : [],
        orders: paperOrders,
        trades: [],
        new_fills: [],
        market_open: true,
        time: 1764045000,
      });
    }
    if (path === "/api/paper/preview") {
      const b = req.postDataJSON() as { qty: number; product: string };
      const lev = b.product === "MTF" ? 4 : b.product === "MIS" ? 5 : 1;
      const margin = (b.qty * 1021) / lev;
      const funded = b.product === "MTF" ? b.qty * 1021 - margin : 0;
      return json(200, {
        ref_price: "1021.00",
        margin: margin.toFixed(2),
        charges: "1.50",
        required: (margin + 1.5).toFixed(2),
        available: "1000000.00",
        enough: true,
        amo: false,
        valid_day: "2026-11-25",
        leverage: String(lev),
        funded: funded.toFixed(2),
        interest_day: (funded * 0.00041).toFixed(2),
      });
    }
    if (path === "/api/paper/orders" && req.method() === "POST") {
      const b = req.postDataJSON() as Record<string, unknown> & {
        qty: number;
        kind: string;
        side: string;
        product: string;
        symbol: string;
      };
      const filled = b.kind === "MARKET";
      const o: PaperOrder = {
        id: paperOrders.length + 1,
        role: "ENTRY",
        price: b.price ?? null,
        trigger: b.trigger ?? null,
        target: b.target ?? null,
        stop: b.stop ?? null,
        reason: "",
        amo: false,
        parent_id: null,
        valid_day: "2026-11-25",
        fill_price: filled ? "1021.51" : null,
        fill_ts: 1764045000,
        placed_at: "2026-11-25T04:30:00Z",
        source: "manual",
        ...b,
        status: filled ? "FILLED" : "OPEN",
      };
      paperOrders.unshift(o);
      if (filled && b.product === "MTF")
        mtfQty += b.side === "buy" ? b.qty : -b.qty;
      else if (filled) paperQty += b.side === "buy" ? b.qty : -b.qty;
      return json(200, o);
    }
    const paperOrder = path.match(/^\/api\/paper\/orders\/(\d+)$/);
    if (paperOrder && req.method() === "PATCH") {
      const o = paperOrders.find((x) => x.id === Number(paperOrder[1]));
      if (!o)
        return json(404, {
          error: { code: "order_not_found", message: "Order not found." },
        });
      const ch = req.postDataJSON() as Record<string, unknown>;
      if (ch.clear_target) o.target = null;
      if (ch.clear_stop) o.stop = null;
      for (const k of ["qty", "price", "trigger", "target", "stop"])
        if (ch[k] !== undefined) o[k] = ch[k];
      if (ch.kind === "MARKET") {
        o.kind = "MARKET";
        o.status = "FILLED";
        o.fill_price = "1021.51";
        if (o.product !== "MTF") paperQty += o.side === "buy" ? o.qty : -o.qty;
      }
      return json(200, o);
    }
    if (paperOrder && req.method() === "DELETE") {
      const o = paperOrders.find((x) => x.id === Number(paperOrder[1]));
      if (!o)
        return json(404, {
          error: { code: "order_not_found", message: "Order not found." },
        });
      o.status = "CANCELLED";
      o.reason = "Cancelled by you";
      return json(200, o);
    }
    if (path === "/api/paper/exit") {
      const ex = req.postDataJSON() as { symbol: string; product: string };
      if (ex.product === "CNC") {
        const sold: PaperOrder = {
          id: paperOrders.length + 1, symbol: ex.symbol, side: "sell", product: "CNC", kind: "MARKET",
          role: "EXIT", qty: tcsHeld, status: "FILLED", fill_price: "987.00", reason: "", amo: false,
          parent_id: null, placed_at: "", source: "manual",
        };
        paperOrders.unshift(sold);
        tcsHeld = 0;
        return json(200, sold);
      }
      const o: PaperOrder = {
        id: paperOrders.length + 1,
        symbol: "RELIANCE",
        side: "sell",
        product: "MIS",
        kind: "MARKET",
        role: "EXIT",
        qty: paperQty,
        status: "FILLED",
        fill_price: "1021.00",
        reason: "",
        amo: false,
        parent_id: null,
        placed_at: "",
        source: "manual",
      };
      paperOrders.unshift(o);
      paperQty = 0;
      return json(200, o);
    }
    if (path === "/api/paper/reset") {
      paperOrders.length = 0;
      paperQty = 0;
      return json(200, { opening: "1000000.00", resets: 1 });
    }
    if (path === "/api/paper/trades") return json(200, []);
    if (path === "/api/paper/charges") return json(200, { brokerage: "14.84", stt: "14.84", exchange: "0.44", sebi: "0.01", stamp: "0.00", dp: "20.00", gst: "6.35", total: "56.48" });
    if (path === "/api/patterns") {
      return json(200, [
        {
          id: "hammer",
          name: "Hammer",
          side: "bull",
          bars: 1,
          kind: "reversal",
          about: "Small body at the top, long lower shadow after a fall.",
          shape: [[44, 48, 10, 47]],
        },
        {
          id: "bullish_engulfing",
          name: "Bullish Engulfing",
          side: "bull",
          bars: 2,
          kind: "reversal",
          about: "A green body that swallows the previous red body.",
          shape: [
            [55, 58, 38, 40],
            [36, 72, 34, 70],
          ],
        },
        {
          id: "evening_star",
          name: "Evening Star",
          side: "bear",
          bars: 3,
          kind: "reversal",
          about: "Long green, small star, long red.",
          shape: [
            [15, 55, 12, 52],
            [62, 70, 58, 64],
            [58, 60, 22, 25],
          ],
        },
        {
          id: "doji",
          name: "Doji",
          side: "neutral",
          bars: 1,
          kind: "indecision",
          about: "Open and close almost equal.",
          shape: [[50, 66, 34, 50.5]],
        },
      ]);
    }
    if (path === "/api/patterns/edges") {
      const sym = (url.searchParams.get("symbol") ?? "RELIANCE").toUpperCase();
      const e = (pattern: string, name: string, rank: number | null, trades: number, avg: number, fails: string[] = []) => ({ pattern, name, rank, qualified: !fails.length, trades, wins: Math.round(trades * 0.7), win_rate: 70, avg, avg_win: 5.9, avg_loss: -3.1, profit_factor: 3.2, recent_trades: 4, recent_avg: avg - 0.4, beats: avg + 0.3, fails });
      return json(200, {
        symbol: sym,
        updated: "2026-11-29",
        since: "2011-12-01",
        baseline: -0.2,
        baseline_trades: 1370,
        min_trades: 8,
        min_profit_factor: 1.5,
        min_recent: 2,
        rows: sym === "TCS" ? [e("hammer", "Hammer", null, 5, 1.6, ["few_trades"])] : [e("hammer", "Hammer", 1, 14, 3.9), e("bullish_engulfing", "Bullish Engulfing", 2, 10, 2.0), e("doji_star", "Doji Star", null, 3, 2.9, ["few_trades"])],
      });
    }
    if (path === "/api/patterns/live") {
      return json(200, {
        market_open: true,
        days: ["2026-11-27", "2026-11-26"],
        rows: [
          {
            symbol: "TCS",
            name: "Tata Consultancy Services Ltd.",
            industry: "IT",
            pattern: "hammer",
            pattern_name: "Hammer",
            side: "bull",
            state: "forming",
            day: "2026-11-27",
            formed: "2026-11-27",
            cap: "large",
            watch: true,
          },
          {
            symbol: "INFY",
            name: "Infosys Ltd.",
            industry: "IT",
            pattern: "bullish_engulfing",
            pattern_name: "Bullish Engulfing",
            side: "bull",
            state: "forming",
            day: "2026-11-27",
            formed: "2026-11-27",
            cap: "large",
            watch: false,
          },
          {
            symbol: "SBIN",
            name: "State Bank of India",
            industry: "Banks",
            pattern: "evening_star",
            pattern_name: "Evening Star",
            side: "bear",
            state: "confirmed",
            day: "2026-11-26",
            formed: "2026-11-26",
            cap: "large",
            watch: false,
            checks: { n: 2, ok: [false, null, true, true, false, false, false], volume: 0.9, candle: 1.2, close: 790, dma: 820, level: 812, level_away: 1.4, rsi: 52, market: -2.1 },
          },
          {
            symbol: "AAVAS",
            name: "Aavas Financiers Ltd.",
            industry: "Finance",
            pattern: "three_outside_up",
            pattern_name: "Three Outside Up",
            side: "bull",
            state: "confirmed",
            day: "2026-11-26",
            formed: "2026-11-26",
            cap: "mid",
            watch: false,
            checks: { n: 3, ok: [true, false, true, true, false, false, false], volume: 1.8, delivery: 0.9, delivery_pct: 31, candle: 1.4, close: 1684, dma: 1550, level: 1540, level_away: 4.5, rsi: 47, market: -2.1 },
          },
          {
            symbol: "AAVAS",
            name: "Aavas Financiers Ltd.",
            industry: "Finance",
            pattern: "bullish_engulfing",
            pattern_name: "Bullish Engulfing",
            side: "bull",
            state: "triggered",
            day: "2026-11-26",
            formed: "2026-11-25",
            cap: "mid",
            watch: false,
            checks: { n: 5, ok: [true, true, true, true, true, false, false], volume: 2.4, delivery: 1.9, delivery_pct: 58, candle: 1.6, close: 1618, dma: 1550, level: 1600, level_away: 0.6, rsi: 44, market: -2.1 },
            edge: { pattern: "bullish_engulfing", name: "Bullish Engulfing", rank: 1, qualified: true, trades: 12, wins: 9, win_rate: 75, avg: 3.4, avg_win: 5.6, avg_loss: -3.2, profit_factor: 5.3, recent_trades: 5, recent_avg: 2.8, beats: 3.1, fails: [] },
          },
          {
            symbol: "ITC",
            name: "ITC Ltd.",
            industry: "FMCG",
            pattern: "hammer",
            pattern_name: "Hammer",
            side: "bull",
            state: "confirmed",
            day: "2026-11-23",
            formed: "2026-11-23",
            cap: "large",
            watch: false,
            tf: "1w",
          },
        ],
        watch_outside: 2,
        mini_week: {
          ITC: [
            { t: "2026-11-02", o: 420, h: 428, low: 410, c: 412 },
            { t: "2026-11-09", o: 412, h: 415, low: 400, c: 402 },
            { t: "2026-11-16", o: 402, h: 404, low: 392, c: 394 },
            { t: "2026-11-23", o: 394, h: 396, low: 380, c: 395 },
          ],
        },
        limits: { volume_x: 1.5, delivery_x: 1.5, candle_x: 1, level_pct: 3, rsi_bull_max: 40, rsi_bear_min: 60, market_days: 20 },
        mini: {
          AAVAS: [
            { t: "2026-11-21", o: 1700, h: 1712, low: 1660, c: 1668 },
            { t: "2026-11-24", o: 1668, h: 1675, low: 1630, c: 1636 },
            { t: "2026-11-25", o: 1636, h: 1640, low: 1610, c: 1618 },
            { t: "2026-11-26", o: 1612, h: 1690, low: 1608, c: 1684 },
          ],
        },
      });
    }
    if (path === "/api/market/movers") {
      const u = url.searchParams.get("universe") ?? "large";
      const mv = (
        symbol: string,
        pct: number,
        volume: number,
        ltp = 1000,
        high52: number | null = 1300,
        low52: number | null = 700,
      ) => ({
        symbol,
        name: `${symbol} Ltd.`,
        industry: "Test",
        token: String(1000 + Math.max(0, INSTRUMENTS.findIndex((i) => i.symbol === symbol)) + (INSTRUMENTS.some((i) => i.symbol === symbol) ? 0 : 500)),
        ltp: ltp.toFixed(2),
        prev_close: (ltp / (1 + pct / 100)).toFixed(2),
        change: ((ltp * pct) / 100).toFixed(2),
        change_pct: pct.toFixed(2),
        volume,
        high52: high52 === null ? null : high52.toFixed(2),
        low52: low52 === null ? null : low52.toFixed(2),
      });
      const rows =
        u === "small"
          ? []
          : u === "mid"
            ? [mv("MIDA", 3.1, 900), mv("MIDB", -2.2, 400)]
            : [
                mv("RELIANCE", 2.1, 5000000, 1296, 1300),
                mv("TCS", -1.3, 1200000),
                mv("INFY", 0.9, 800000),
                mv("SBIN", -0.4, 9000000, 702, 1000, 700),
              ];
      return json(200, { universe: u, rows, time_ist });
    }
    if (path === "/api/patterns/today") {
      return json(200, {
        day: "2026-11-26",
        rows: [
          {
            symbol: "TCS",
            name: "Tata Consultancy Services Ltd.",
            industry: "Information Technology",
            pattern: "hammer",
            pattern_name: "Hammer",
            side: "bull",
            state: "triggered",
          },
          {
            symbol: "SBIN",
            name: "State Bank of India",
            industry: "Banks",
            pattern: "evening_star",
            pattern_name: "Evening Star",
            side: "bear",
            state: "confirmed",
          },
        ],
      });
    }
    if (path === "/api/delivery") {
      // Usual ~45% delivery, a run of high days (accumulation) and two spikes.
      const cs = candles(260, 86400);
      const pct = cs.map((_, i) => (i === 240 ? 92 : i === 252 ? 95 : i >= 225 && i < 232 ? 70 : 45));
      return json(200, {
        days: cs.map((c) => new Date((c.t + 19800) * 1000).toISOString().slice(0, 10)),
        qty: cs.map((c, i) => Math.round((c.v * pct[i]) / 100) * (i === 240 || i === 252 ? 3 : 1)),
        pct,
      });
    }
    if (path === "/api/patterns/marks") {
      const cs = candles(260, 86400);
      return json(200, [
        {
          t: cs[250].t,
          pattern: "hammer",
          name: "Hammer",
          side: "bull",
          after: 3.1,
          skipped: null,
          trade: {
            entry_t: cs[251].t,
            entry: 1400,
            exit_t: cs[255].t,
            exit: 1512,
            ret: 8,
            mfe: 9,
            mae: -1,
            outcome: "target",
            stop: 1288,
            target: 1512,
            bars: 4,
            days: 6,
          },
        },
        {
          t: cs[200].t,
          pattern: "evening_star",
          name: "Evening Star",
          side: "bear",
        },
      ]);
    }
    if (path === "/api/patterns/backtest") {
      const cs = candles(260, 86400).map((c) => ({
        t: c.t,
        o: Number(c.o),
        h: Number(c.h),
        l: Number(c.l),
        c: Number(c.c),
      }));
      const occ = (
        i: number,
        pattern: string,
        side: string,
        ret: number | null,
      ) => ({
        pattern,
        side,
        start_t: cs[i].t,
        end_t: cs[i].t,
        after: ret === null ? 0.4 : ret,
        skipped:
          ret === null ? (side === "neutral" ? "neutral" : "no_target") : null,
        trade:
          ret === null
            ? null
            : {
                entry_t: cs[i + 1].t,
                entry: cs[i + 1].o,
                exit_t: cs[i + 5].t,
                exit: cs[i + 5].c,
                ret,
                mfe: Math.max(ret, 0) + 1.2,
                mae: Math.min(ret, 0) - 0.8,
                outcome: ret < 0 ? "stop" : "target",
                stop: Math.round(cs[i + 1].o * 0.92 * 100) / 100,
                target: Math.round(cs[i + 1].o * 1.05 * 100) / 100,
                bars: 5,
                days: 7,
              },
      });
      const ck = (n: number) => ({ checks: { n, ok: Array.from({ length: 7 }, (_, k) => k < n), volume: 1.5 + n / 10, delivery: 1.5, delivery_pct: 50, candle: 1.2, close: 100, dma: 90, level: 98, level_away: 2, rsi: 35, market: 1.2 } });
      const occurrences = [
        { ...occ(40, "hammer", "bull", 3.2), ...ck(5) },
        { ...occ(60, "hammer", "bull", null), skipped: "too_close", target_gap: 1.2, ...ck(2) },
        { ...occ(80, "hammer", "bull", -1.1), ...ck(4) },
        { ...occ(120, "bullish_engulfing", "bull", 4.4), ...ck(3) },
        { ...occ(150, "hammer", "bull", 2.5), ...ck(3) },
        { ...occ(170, "evening_star", "bear", 1.8), ...ck(6) },
        occ(200, "doji", "neutral", null),
        { ...occ(230, "hammer", "bull", 1.9), ...ck(5) },
        { ...occ(240, "hammer", "bull", null), ...ck(1) },
      ];
      // B1 is the base; the other approaches scale its results so the comparison differs
      const SCALE = { A1: 0.6, A2: 1.3, B1: 1, B2: 1.1 };
      const asked = (route.request().postDataJSON() ?? {}) as { symbol?: string };
      const sym = (asked.symbol ?? "RELIANCE").toUpperCase();
      const stat = (
        pattern: string,
        name: string,
        side: string,
        seen: number,
        trades: number,
        wins: number,
        f = 1,
      ) => ({
        pattern,
        name,
        side,
        seen,
        trades,
        wins,
        losses: trades - wins,
        open: 0,
        win_rate: trades ? Math.round((wins / trades) * 1000) / 10 : null,
        avg_ret: Math.round(1.42 * f * 100) / 100,
        avg_win: 2.9,
        avg_loss: -1.1,
        best: 4.4,
        worst: -1.1,
        avg_bars: 5,
        profit_factor: 2.4,
        targets: wins,
        stops: trades - wins,
        trails: 0,
        time_exits: 0,
        not_taken:
          seen > trades
            ? side === "neutral"
              ? { neutral: seen - trades }
              : { no_target: seen - trades }
            : {},
        up_after: seen - 1,
        down_after: 1,
      });
      return json(200, {
        symbol: sym,
        name: sym === "RELIANCE" ? "Reliance Industries Ltd." : sym === "SBIN" ? "State Bank of India" : `${sym} Ltd.`,
        as_of: "2026-11-26",
        years: 5,
        rule: "Stop-loss just under the pattern's low (0.2 ATR below it). Target = 2x the risk, or the last swing high when nearer; no trade when it is under 1.5R; sold after 15 days if neither is hit. Trailing: from +1R the stop moves to the entry, then 2 ATR behind the best price, 30 days at most. Breakout buys need the high crossed within 2 days and are skipped after a gap of more than 1 ATR. Bullish patterns only. ₹1,00,000 a trade; returns are after charges and slippage.",
        min_target_r: 1.5,
        approaches: [
          { code: "A1", name: "Open + Target", how: "Buy at the next day's open. Sell at the target or the SL.", alerts: false },
          { code: "A2", name: "Open + Trailing", how: "Buy at the next day's open. No target: the SL moves up behind the price.", alerts: false },
          { code: "B1", name: "Breakout + Target", how: "Buy only when the price crosses the pattern's high (within 2 days). Sell at the target or the SL.", alerts: true },
          { code: "B2", name: "Breakout + Trailing", how: "Buy only when the price crosses the pattern's high (within 2 days). No target: the SL moves up behind the price.", alerts: false },
        ],
        limits: { volume_x: 1.5, delivery_x: 1.5, candle_x: 1, level_pct: 3, rsi_bull_max: 40, rsi_bear_min: 60, market_days: 20 },
        candles: cs,
        occurrences: occurrences.map((o) => {
          const { trade, skipped, ...rest } = o;
          const gap = "target_gap" in o ? o.target_gap : null;
          const by = Object.fromEntries(
            Object.entries(SCALE).map(([code, f]) => [
              code,
              o.side === "bear"
                ? { trade: null, skipped: "bearish", target_gap: null }
                : { trade: trade ? { ...trade, ret: Math.round(trade.ret * f * 100) / 100, gross: Math.round((trade.ret * f + 0.38) * 100) / 100 } : null, skipped, target_gap: gap },
            ]),
          );
          return { ...rest, by };
        }),
        stats: Object.fromEntries(
          Object.entries(SCALE).map(([code, f]) => [
            code,
            [
              stat("hammer", "Hammer", "bull", 5, 4, 3, f),
              stat("bullish_engulfing", "Bullish Engulfing", "bull", 1, 1, 1, f),
              stat("evening_star", "Evening Star", "bear", 1, 0, 0),
              stat("doji", "Doji", "neutral", 1, 0, 0),
            ],
          ]),
        ),
        today: [
          {
            pattern: "hammer",
            name: "Hammer",
            side: "bull",
            state: "confirmed",
            end_t: cs[cs.length - 1].t,
          },
        ],
      });
    }
    if (path === "/api/telegram" && req.method() === "GET")
      return json(200, {
        configured: true,
        bot: "tradelab_bot",
        linked: false,
        alerts: ["fills", "stops", "board", "auto", "system"],
        kinds: ["fills", "stops", "board", "patterns", "auto", "system"],
      });
    if (path === "/api/telegram/link")
      return json(200, {
        code: "AB12CD34",
        url: "https://t.me/tradelab_bot?start=AB12CD34",
      });
    if (path.startsWith("/api/paper/auto")) {
      const available = [
        {
          id: "ema-20-50-cross",
          name: "EMA 20/50 crossover",
          category: "trend",
        },
        {
          id: "rsi-30-70",
          name: "RSI 30/70 reversal",
          category: "mean_reversion",
        },
      ];
      if (path === "/api/paper/auto/kill") auto = { ...auto, enabled: false };
      else if (req.method() === "PUT") {
        const b = req.postDataJSON() as {
          enabled: boolean;
          strategies: string[];
          universe: string;
          per_trade: string;
        };
        auto = { ...auto, ...b, per_trade: Number(b.per_trade).toFixed(2) };
      }
      return json(200, {
        ...auto,
        available,
        universes: ["NIFTY50", "NIFTYNXT50", "NIFTYMID100", "WATCHLIST"],
      });
    }
    const mtfInfo = path.match(/^\/api\/paper\/mtf\/([A-Z0-9&_-]+)$/);
    if (mtfInfo) {
      const lev: Record<string, string> = { RELIANCE: "4.00", AFCONS: "2.86" };
      const l = lev[mtfInfo[1]];
      return json(
        200,
        l
          ? {
              eligible: true,
              leverage: l,
              margin: (100 / Number(l)).toFixed(2),
              day: "2026-11-27",
            }
          : { eligible: false, leverage: null, margin: null, day: null },
      );
    }
    if (path === "/api/paper/analysis") {
      const points = Array.from({ length: 260 }, (_, i) => {
        const d = new Date(Date.UTC(2025, 10, 27) + i * 86400000 * 1.4)
          .toISOString()
          .slice(0, 10);
        const invested = 60000 + Math.min(i, 120) * 120;
        return {
          day: d,
          invested: invested.toFixed(2),
          value: (invested * (0.9 + Math.sin(i / 18) * 0.06)).toFixed(2),
        };
      });
      return json(200, {
        as_of: "2026-11-26",
        value: "60765.20",
        invested: "74743.25",
        pnl: "-13978.05",
        pnl_pct: "-18.70",
        points,
        days: 365,
        intraday: Array.from({ length: 50 }, (_, i) => ({
          ts: 1764044100 - 86400 + i * 900 + (i >= 25 ? 86400 - 25 * 900 : 0),
          invested: "74743.25",
          value: (60000 + Math.sin(i / 4) * 600).toFixed(2),
        })),
        portfolio: { xirr: "-3.66", absolute: "-18.70" },
        nifty: { xirr: "4.67", absolute: "4.70" },
        market_cap: [
          {
            name: "Large cap",
            stocks: 3,
            value: "16678.20",
            invested: "17937.50",
            pct: "27.69",
            items: [
              {
                symbol: "RELIANCE",
                name: "Reliance Industries Ltd.",
                qty: 5,
                value: "6200.00",
                invested: "6500.00",
                pct: "10.20",
              },
              {
                symbol: "TCS",
                name: "Tata Consultancy Services Ltd.",
                qty: 2,
                value: "5900.00",
                invested: "6100.00",
                pct: "9.71",
              },
              {
                symbol: "SBIN",
                name: "State Bank of India",
                qty: 5,
                value: "4578.20",
                invested: "5337.50",
                pct: "7.53",
              },
            ],
          },
          {
            name: "Mid cap",
            stocks: 3,
            value: "16003.80",
            invested: "18651.70",
            pct: "26.57",
            items: [],
          },
          {
            name: "Small cap",
            stocks: 5,
            value: "27545.60",
            invested: "38154.05",
            pct: "45.74",
            items: [],
          },
        ],
        sectors: [
          {
            name: "Defence",
            stocks: 2,
            value: "13188.00",
            invested: "14018.60",
            pct: "21.70",
            items: [
              {
                symbol: "HAL",
                name: "Hindustan Aeronautics Ltd.",
                qty: 3,
                value: "13188.00",
                invested: "14018.60",
                pct: "21.70",
              },
            ],
          },
          {
            name: "Food & Beverages",
            stocks: 2,
            value: "11720.70",
            invested: "14063.40",
            pct: "19.29",
            items: [],
          },
          {
            name: "Information Technology",
            stocks: 1,
            value: "11090.00",
            invested: "14615.15",
            pct: "18.25",
            items: [],
          },
          {
            name: "Financial Services",
            stocks: 2,
            value: "10425.20",
            invested: "11336.10",
            pct: "17.16",
            items: [],
          },
          {
            name: "Others",
            stocks: 4,
            value: "14341.30",
            invested: "20710.00",
            pct: "23.60",
            items: [],
          },
        ],
        assets: [
          {
            name: "Stocks",
            stocks: 11,
            value: "60765.20",
            invested: "74743.25",
            pct: "5.73",
            items: [],
          },
          {
            name: "Cash",
            stocks: 0,
            value: "1000000.00",
            invested: "1000000.00",
            pct: "94.27",
            items: [],
          },
        ],
        fy: "2026-27",
        stcg: "12000.00",
        ltcg: "0.00",
        saving: "2496.00",
        harvest: [
          {
            symbol: "ZENSARTECH",
            name: "Zensar Technologies",
            qty: 20,
            short_loss: "3525.20",
            long_loss: "0.00",
          },
        ],
      });
    }
    if (path === "/api/journal/patterns/week") {
      const monday = url.searchParams.get("monday") ?? "2026-11-30";
      const latest = monday === "2026-11-30";
      return json(200, {
        code: url.searchParams.get("code") ?? "B1",
        start: monday,
        end: latest ? "2026-12-04" : "2026-11-27",
        prev: latest ? "2026-11-23" : "2026-11-16",
        next: latest ? null : "2026-11-30",
        new: latest ? 9 : 3,
        bought: latest ? 6 : 2,
        not_bought: 2,
        closed: latest
          ? [
              { symbol: "LT", pattern: "hammer", pattern_name: "Hammer", status: "target", net_rs: 9180, net_pct: 9.4, days: 7 },
              { symbol: "ITC", pattern: "piercing_line", pattern_name: "Piercing Line", status: "stop", net_rs: -4950, net_pct: -4.9, days: 3 },
            ]
          : [],
        running: [{ symbol: "HAL", net_rs: 3872 }],
        booked: latest ? 4230 : 0,
        open_rs: 3872,
        won: latest ? 1 : 0,
        per_trade: latest ? 2.25 : null,
        days: [
          { day: monday, pnl: 2140 },
          { day: "2026-12-01", pnl: -880 },
          { day: "2026-12-02", pnl: 5310 },
          { day: "2026-12-03", pnl: 1620 },
          { day: "2026-12-04", pnl: 7210 },
        ],
        ways: { A1: 1.2, A2: 3.1, B1: 2.25, B2: 3.8 },
      });
    }
    if (path === "/api/journal/patterns") {
      const tr = (code: string, status: string, x: Record<string, unknown> = {}) => ({
        code,
        status,
        skip: null,
        qty: 22,
        entry_day: "2026-11-27",
        entry: 4512,
        stop: 4366,
        cur_stop: 4366,
        target: code.endsWith("1") ? 4804 : null,
        exit_day: "2026-12-04",
        exit: 4688,
        last: 4688,
        gross: 3.9,
        cost: 0.38,
        net: 3.52,
        net_rs: 3492,
        today_rs: status === "running" ? 1232 : null,
        high: 4701,
        low: 4528,
        days: 6,
        exit_by: "2026-12-17",
        ...x,
      });
      const none = { qty: null, entry_day: null, entry: null, stop: null, cur_stop: null, target: null, exit_day: null, exit: null, last: null, gross: null, cost: null, net: null, net_rs: null, high: null, low: null, days: null, exit_by: null };
      const sig = (id: number, symbol: string, name: string, pattern: string, pattern_name: string, formed: string, trades: Record<string, unknown>, x: Record<string, unknown> = {}) => ({
        id,
        symbol,
        name,
        pattern,
        pattern_name,
        formed,
        rank: 1,
        edge_avg: 4.98,
        edge_trades: 11,
        edge_win: 81.8,
        checks: { n: 5, ok: [true, true, true, true, true, false, false] },
        buy_above: 4512,
        buy_until: "2026-11-30",
        trades,
        ...x,
      });
      return json(200, {
        updated: "2026-12-04",
        started: "2026-11-12",
        approaches: [
          { code: "A1", name: "Open + Target", how: "Buy at the next day's open. Sell at the target or the SL.", alerts: false },
          { code: "A2", name: "Open + Trailing", how: "Buy at the next day's open. No target: the SL moves up behind the price.", alerts: false },
          { code: "B1", name: "Breakout + Target", how: "Buy only when the price crosses the pattern's high (within 2 days). Sell at the target or the SL.", alerts: true },
          { code: "B2", name: "Breakout + Trailing", how: "Buy only when the price crosses the pattern's high (within 2 days). No target: the SL moves up behind the price.", alerts: false },
        ],
        signals: [
          sig(4, "SBIN", "State Bank of India", "hammer", "Hammer", "2026-12-03", { A1: tr("A1", "running", { entry: 806, exit: 806.1, last: 806.1, net: -0.4, net_rs: -50, days: 1 }), A2: tr("A2", "running", { days: 1 }), B1: tr("B1", "waiting", none), B2: tr("B2", "waiting", none) }, { buy_above: 812.4, buy_until: "2026-12-07" }),
          sig(1, "HAL", "Hindustan Aeronautics", "inverted_hammer", "Inverted Hammer", "2026-11-26", { A1: tr("A1", "target", { entry: 4430, exit: 4558, net: 2.5, net_rs: 2440 }), A2: tr("A2", "running"), B1: tr("B1", "running"), B2: tr("B2", "running", { cur_stop: 4512 }) }),
          sig(3, "ITC", "ITC Ltd.", "piercing_line", "Piercing Line", "2026-11-17", { A1: tr("A1", "stop", { entry: 421.3, exit: 400.7, net: -5.3, net_rs: -5300, exit_day: "2026-11-20" }), A2: tr("A2", "stop", { net: -5.3, net_rs: -5300, exit_day: "2026-11-20" }), B1: tr("B1", "stop", { entry: 421.3, exit: 400.7, net: -4.9, net_rs: -4950, exit_day: "2026-11-20", days: 3 }), B2: tr("B2", "stop", { net: -4.9, net_rs: -4950, exit_day: "2026-11-20" }) }),
          sig(2, "LT", "Larsen & Toubro", "hammer", "Hammer", "2026-11-12", { A1: tr("A1", "target", { net: 8.1, net_rs: 8100, exit_day: "2026-11-21" }), A2: tr("A2", "trail", { net: 14.2, net_rs: 14200, exit_day: "2026-11-28" }), B1: tr("B1", "target", { entry: 3640, exit: 3982, net: 9.4, net_rs: 9180, exit_day: "2026-11-21", days: 7 }), B2: tr("B2", "trail", { net: 15, net_rs: 15000, exit_day: "2026-11-28" }) }),
        ],
      });
    }
    if (/^\/api\/journal\/patterns\/\d+\/days$/.test(path)) {
      return json(200, [
        { day: "2026-11-27", close: 4540, day_rs: 616, total_rs: 616, stop: 4366 },
        { day: "2026-11-30", close: 4598, day_rs: 1276, total_rs: 1892, stop: 4366 },
        { day: "2026-12-01", close: 4571, day_rs: -594, total_rs: 1298, stop: 4366 },
        { day: "2026-12-02", close: 4655, day_rs: 1848, total_rs: 3146, stop: 4512 },
      ]);
    }
    if (path === "/api/journal") {
      if (req.method() === "POST") {
        const p = req.postDataJSON() as {
          symbol: string;
          side: string;
          sl_pct: string;
          target_pct: string;
          reason: string;
        };
        const e = jEntry(journal.length + 1, {
          source: "manual",
          symbol: p.symbol,
          side: p.side,
          score: null,
          strategies: [],
          strategy_names: [],
          reason: p.reason,
          sl_pct: p.sl_pct,
          target_pct: p.target_pct,
          entry_day: null,
          entry_price: null,
          r5: null,
          r10: null,
          r20: null,
          n5: null,
          n10: null,
          n20: null,
          max_up: null,
          max_down: null,
          exit_day: null,
          exit_price: null,
          exit_ret: null,
          exit_reason: null,
          held: null,
          status: "waiting",
          day: "2026-11-25",
        });
        journal.unshift(e);
        return json(201, e);
      }
      return json(200, journal);
    }
    if (path === "/api/posts") {
      if (req.method() === "POST") {
        const p: MockPost = { ...(req.postDataJSON() as Pick<MockPost, "tag" | "title" | "body">), id: posts.length + 10, author: user?.name ?? "", mine: true, created_at: "2026-11-23T05:00:00Z", edited: false };
        posts = [p, ...posts];
        return json(201, p);
      }
      return json(200, posts);
    }
    const postId = /^\/api\/posts\/(\d+)$/.exec(path)?.[1];
    if (postId) {
      const id = Number(postId);
      if (req.method() === "DELETE") {
        posts = posts.filter((p) => p.id !== id);
        return route.fulfill({ status: 204 });
      }
      posts = posts.map((p) => (p.id === id ? { ...p, ...(req.postDataJSON() as object), edited: true } : p));
      return json(200, posts.find((p) => p.id === id));
    }
    if (path === "/api/journal/changes") {
      if (req.method() === "POST") {
        const c = {
          ...(req.postDataJSON() as object),
          id: changes.length + 1,
          created_at: "2026-11-25T10:00:00Z",
        };
        changes.unshift(c);
        return json(201, c);
      }
      return json(200, changes);
    }
    if (path === "/api/board") {
      const side = url.searchParams.get("side") ?? "bull";
      const hit = (id: string, name: string, family: string, age: number) => ({
        strategy_id: id,
        name,
        family,
        age,
        proven: {
          trades: 12,
          win_rate_pct: 66.7,
          profit_factor: 1.84,
          return_pct: 45.2,
          buy_hold_pct: 30,
        },
      });
      return json(200, {
        day: "2026-11-20",
        days: ["2026-11-20", "2026-11-19"],
        side,
        score_version: 1,
        stocks: 501,
        rows:
          side === "bull"
            ? [
                {
                  symbol: "RELIANCE",
                  name: "Reliance Industries Ltd.",
                  industry: "Oil Gas",
                  indices: ["NIFTY50", "NIFTY500"],
                  score: 82,
                  families: ["trend", "momentum", "breakout", "volume"],
                  close: "1351.00",
                  change_pct: "2.40",
                  journal_id: 7,
                  sl_pct: "5.00",
                  patterns: ["Hammer (triggered)"],
                  hits: [
                    hit("rsi-30-70", "RSI 30/70 reversal", "mean_reversion", 0),
                    hit("ema-20-50-cross", "EMA 20/50 crossover", "trend", 2),
                  ],
                },
                {
                  symbol: "TCS",
                  name: "Tata Consultancy Services Ltd.",
                  industry: "IT",
                  indices: ["NIFTY50"],
                  score: 35,
                  families: ["trend"],
                  close: "3100.00",
                  change_pct: "-0.50",
                  hits: [
                    hit("ema-20-50-cross", "EMA 20/50 crossover", "trend", 4),
                  ],
                },
              ]
            : [
                {
                  symbol: "SBIN",
                  name: "State Bank of India",
                  industry: "Banks",
                  indices: ["BANKNIFTY"],
                  score: 55,
                  families: ["momentum"],
                  close: "800.00",
                  change_pct: "-1.20",
                  hits: [hit("rsi-30-70", "RSI 30/70 reversal", "momentum", 1)],
                },
              ],
      });
    }
    if (path === "/api/backtests/multi" && req.method() === "POST") {
      return json(
        200,
        multiResult((req.postDataJSON() as { symbols: string[] }).symbols),
      );
    }
    if (path === "/api/backtests/scan" && req.method() === "POST") {
      const body = req.postDataJSON() as {
        timeframe: string;
        strategy_ids: string[];
      };
      if (body.timeframe === "15m")
        return json(409, {
          error: {
            code: "not_enough_data",
            message: "Not enough candles for this stock and timeframe yet.",
          },
        });
      return json(200, scanResult(body.timeframe, body.strategy_ids));
    }
    if (path === "/api/backtests" && req.method() === "POST") {
      const body = req.postDataJSON() as {
        symbol: string;
        strategy_id?: string;
        strategy?: { id: string };
      };
      if (body.symbol === "TCS")
        return json(409, {
          error: {
            code: "not_enough_data",
            message: "Not enough candles for this stock and timeframe yet.",
          },
        });
      const result = {
        ...backtestResult(body.symbol, body.strategy_id ?? "", body.strategy),
        run_id: runs.length + 1,
        saved: false,
        cached: false,
      };
      const s = result.summary as Record<string, unknown> & {
        stats: { trades: number; win_rate_pct: string };
      };
      runs.push({
        item: {
          id: result.run_id,
          symbol: result.symbol,
          strategy_id: (result.strategy as { id: string }).id,
          strategy_name: (result.strategy as { name: string }).name,
          timeframe: result.timeframe,
          period: result.period,
          saved: false,
          name: "",
          notes: "",
          tags: [],
          summary: {
            return_pct: s.return_pct,
            cagr_pct: s.cagr_pct,
            max_drawdown_pct: s.max_drawdown_pct,
            trades: s.stats.trades,
            win_rate_pct: s.stats.win_rate_pct,
            net_pnl: s.net_pnl,
            after_tax_return_pct: "10.00",
            buy_hold_pct: result.buy_hold_pct,
            start_t: result.start_t,
            end_t: result.end_t,
            capital: s.capital,
          },
          created_at: "2026-11-24T10:00:00Z",
          used_at: "2026-11-24T10:00:00Z",
          expires_at: "2026-12-24T00:00:00Z",
        },
        request: body,
        result,
      });
      return json(200, result);
    }
    return json(404, { error: { code: "not_found", message: "Not mocked" } });
  });
  return calls;
}
