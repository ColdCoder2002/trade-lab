/** Mock simulator: Mon 5 Jan 2026 replayed (estimated premiums), wallet state kept per test. */

const OPEN = 1767584700; // 09:15 IST
const E = "2026-01-06";

function payload() {
  const minutes = Array.from({ length: 375 }, (_, i) => {
    const o = Math.round((26000 + 40 * Math.sin(i / 30)) * 100);
    const c = Math.round((26000 + 40 * Math.sin((i + 1) / 30)) * 100);
    return [OPEN + 60 * i, o, Math.max(o, c) + 300, Math.min(o, c) - 300, c];
  });
  const history = Array.from({ length: 75 }, (_, i) => [
    OPEN - 3 * 86400 + 300 * i,
    2590000,
    2591000,
    2589000,
    2590000,
    0,
  ]);
  return {
    v: 1,
    day: "2026-01-05",
    underlying: "NIFTY",
    label: "Nifty 50",
    index_token: "99926000",
    vix_token: "99926017",
    rate: 0.065,
    open_ts: OPEN,
    close_ts: OPEN + 22500,
    square_off_ts: OPEN + 21600,
    expiry: E,
    lot_size: 65,
    step: 50,
    estimated: true,
    spot_prev: 2590000,
    minutes,
    history,
    vix_prev: 1200,
    vix: Array.from({ length: 75 }, (_, i) => [
      OPEN + 300 * i,
      1200,
      1210,
      1190,
      1205,
    ]),
    future: null,
    iv: minutes.map(() => 0.12),
    options: Array.from({ length: 31 }, (_, i) => 25250 + 50 * i).flatMap((k) =>
      (["CE", "PE"] as const).map((opt) => ({
        token: `S260106${opt[0]}${k}`,
        symbol: `NIFTY06JAN26${k}${opt}`,
        strike: k,
        opt,
        real: false,
        prev: 5000,
        iv: null,
        oi: null,
      })),
    ),
    levels: [
      {
        at: OPEN,
        session: "2026-01-05",
        levels: [
          { kind: "PDH", price: "25910.00" },
          { kind: "PDL", price: "25890.00" },
        ],
        cpr: null,
        day: { kind: "FORMING", reasons: [] },
      },
      {
        at: OPEN + 900,
        session: "2026-01-05",
        levels: [
          { kind: "ORH", price: "26030.00" },
          { kind: "ORL", price: "25990.00" },
        ],
        cpr: null,
        day: { kind: "RANGE", reasons: ["Closes inside the opening range"] },
      },
    ],
  };
}

export function fnoSimMock(paper: () => Record<string, unknown>) {
  let day: string | null = null;
  let clock: number | null = null;
  const snap = () => ({ ...paper(), sim_day: day, clock_ts: clock });
  return {
    days: () => ({
      days: ["2026-01-02", "2026-01-05"],
      real_from: "2026-12-03",
      bhav_from: null,
      packet: "3.0",
    }),
    day: payload,
    sync: (body: { ts?: number }) => {
      if (day && body.ts) clock = Math.max(clock ?? 0, body.ts);
      return snap();
    },
    start: (body: { day: string }) => {
      day = body.day;
      clock = OPEN;
      return snap();
    },
    reset: () => {
      day = clock = null;
      return snap();
    },
  };
}

const CALL = {
  day: "2026-01-05",
  side: "CE",
  strike: 26000,
  reason: "Closed above the opening range high 26010",
  stop: "25990",
  target: "26070",
  entry_ts: OPEN + 1800, // 09:45
  entry: "120.50",
  exit_ts: OPEN + 4500, // 10:30
  exit: "160.00",
  exit_kind: "TARGET",
  lots: 2,
  qty: 130,
  risk: "4800.00",
  charges: "75.00",
  pnl: "5060.00",
  r: "1.05",
  expiry_day: false,
  source: "model",
};

/** Replay calls of the mocked day and the strategy report cards. */
export const fnoStrategiesMock = {
  calls: () => ({
    day: "2026-01-05",
    calls: [{ ...CALL, strategy: "orb", name: "Opening range breakout" }],
  }),
  cards: () => {
    const sum = (trades: number, avg: string, pnl: string) => ({
      trades,
      wins: Math.round(trades / 2),
      win_rate: "48.00",
      avg_r: avg,
      profit_factor: "1.31",
      pnl,
      charges: "9000.00",
      max_dd_r: "8.50",
    });
    const card = (key: string, name: string, passed: boolean) => ({
      key,
      name,
      idea: "Idea",
      status: "ok",
      alerts: false,
      testing: true,
      auto: false,
      ran_at: "2026-12-13T20:00:00Z",
      days: 1461,
      first_day: "2021-01-01",
      last_day: "2026-12-12",
      passed,
      reasons: passed ? [] : ["Test average 0.05R (need 0.15R)"],
      train: sum(300, "0.22", "150000.00"),
      test: sum(120, passed ? "0.25" : "0.05", passed ? "90000.00" : "-4000.00"),
      skipped: passed ? {} : { too_risky: 3 },
      checks: [
        { label: "Profit in 2021-24", ok: true, value: "Rs 150000.00", need: "> 0" },
        { label: "Test average", ok: passed, value: passed ? "0.25R" : "0.05R", need: ">= 0.15R" },
      ],
      money: { avg_win: "9000.00", avg_loss: "-4500.00", avg_used: "20000.00", avg_lots: "3.40", worst_fall: "38000.00", curve: [0, 30000, 12000, passed ? 90000 : -4000] },
      by_trend: {
        with: { train: sum(80, "0.30", "60000.00"), test: sum(40, "0.40", "50000.00"), passed: true, reasons: [] },
        against: { train: sum(20, "-0.50", "-30000.00"), test: sum(10, "-0.42", "-20000.00"), passed: false, reasons: ["x"] },
        range: { train: sum(200, "0.20", "120000.00"), test: sum(70, "0.10", "60000.00"), passed: false, reasons: ["x"] },
        forming: { train: sum(0, "0", "0.00"), test: sum(0, "0", "0.00"), passed: false, reasons: ["x"] },
      },
    });
    return {
      items: [
        { ...card("orb", "Opening range breakout", true), tier: "pass", group: "Breakouts" },
        { ...card("sweep", "Liquidity sweep (fake breakout)", false), tier: "near", group: "Reversal" },
        { ...card("rejection", "Rejection wick at a level", false), status: "not_run", train: null, test: null, money: null, last_day: null, tier: "untested", group: "Reversal" },
      ],
    };
  },
  trades: () => ({
    key: "orb",
    trades: [{ ...CALL, day: "2025-06-02", entry_ts: CALL.entry_ts - 86400 * 200, r: "-1.02", pnl: "-4900.00", exit_kind: "STOP" }, CALL],
  }),
};
