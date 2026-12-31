// F&O paper history (funds, P&L per day, rules, journal) and live calls for the mocked API.
// Sample: trades since Tue 1 Dec 2026, today Tue 15 Dec 2026.

const TODAY = "2026-12-15";
const ist = (day: string, h: number, m: number) => Date.parse(`${day}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00+05:30`) / 1000;

// day, net P&L, trades, wins
const DAYS: [string, number, number, number][] = [
  ["2026-12-01", 2140, 2, 2],
  ["2026-12-02", -860, 1, 0],
  ["2026-12-03", 5480, 3, 2],
  ["2026-12-04", -3120, 2, 0],
  ["2026-12-07", 980, 1, 1],
  ["2026-12-08", 7260, 2, 2],
  ["2026-12-09", -1490, 2, 1],
  ["2026-12-11", 3310, 2, 1],
  ["2026-12-14", -4870, 3, 0],
  ["2026-12-15", 1650, 1, 1],
];

type Trip = Record<string, unknown> & { order_id: number; note: { why: string; review: string } | null };

function trips(): Trip[] {
  const rows: [string, number, number, string, number, number, string, number, string | null, string | null][] = [
    // day, opened h, m, side, strike, entry, closed_by, exit, call, why
    ["2026-12-15", 10, 2, "CE", 26200, 118.4, "TARGET", 143.8, "Opening range breakout", "ORB call, Nifty closed above 26,180 with volume."],
    ["2026-12-14", 9, 41, "PE", 26150, 96.2, "STOP", 78.5, null, "Gap down, thought it would break PDL."],
    ["2026-12-14", 11, 5, "PE", 26100, 88.0, "STOP", 74.1, null, null],
    ["2026-12-14", 13, 22, "CE", 26100, 101.5, "SQUAREOFF", 92.3, null, null],
    ["2026-12-11", 10, 15, "CE", 26050, 110.0, "TARGET", 136.2, null, "Retest of yesterday's high held."],
    ["2026-12-11", 14, 2, "PE", 26100, 84.6, "STOP", 76.0, null, null],
    ["2026-12-09", 9, 50, "CE", 25950, 121.0, "EXIT", 119.2, null, null],
  ];
  return rows.map(([day, h, m, opt, strike, entry, by, exit, call, why], i) => {
    const qty = 65 * (i % 3 === 0 ? 2 : 1);
    const gross = Math.round((exit - entry) * qty * 100) / 100;
    const charges = 62.4;
    return {
      order_id: 900 - i,
      symbol: `NIFTY22DEC26${strike}${opt}`,
      opt,
      strike: String(strike),
      expiry: "2026-12-22",
      product: "MIS",
      direction: "long",
      qty,
      lots: qty / 65,
      opened_ts: ist(day, h, m),
      closed_ts: ist(day, h + 1, m),
      avg_entry: entry.toFixed(2),
      avg_exit: exit.toFixed(2),
      closed_by: by,
      gross: gross.toFixed(2),
      charges: charges.toFixed(2),
      net: (gross - charges).toFixed(2),
      call,
      note: why ? { why, review: i === 1 ? "Entered against the trend. Wait for the 09:30 range next time." : "" } : null,
    };
  });
}

function summary(stops: number, keep: boolean) {
  const blocked = stops >= 3 && !keep;
  const net = DAYS.reduce((n, d) => n + d[1], 0);
  const trades = DAYS.reduce((n, d) => n + d[2], 0);
  const wins = DAYS.reduce((n, d) => n + d[3], 0);
  return {
    funds: {
      total: "1000000.00",
      locked: "0.00",
      capital: "1000000.00",
      equity: (1000000 + net).toFixed(2),
      available: (1000000 + net - 15392).toFixed(2),
      in_use: "15392.00",
    },
    totals: {
      net: net.toFixed(2),
      gross: (net + 1310).toFixed(2),
      charges: "1310.00",
      trades,
      wins,
      win_rate: ((wins * 100) / trades).toFixed(1),
      avg_win: "2318.40",
      avg_loss: "-1514.20",
      best_day: "7260.00",
      worst_day: "-4870.00",
      green_days: DAYS.filter((d) => d[1] > 0).length,
      red_days: DAYS.filter((d) => d[1] < 0).length,
      first_day: DAYS[0][0],
    },
    days: DAYS.map(([day, n, t, w]) => ({ day, net: n.toFixed(2), trades: t, wins: w })),
    rules: {
      blocked: blocked ? "3 stop-losses in a row today. No new trades today." : null,
      risk_pct: "1",
      risk_rs: "10000",
      day_pnl: "1650.00",
      week_pnl: "-3220.00",
      month_pnl: net.toFixed(2),
      day_limit: "20000.00",
      week_limit: "40000.00",
      month_limit: "80000.00",
      stops_in_a_row: stops,
      stops_block: blocked,
      keep_trading: keep,
      peak: "1013990.00",
    },
    today: TODAY,
  };
}

function call(id: number, over: Record<string, unknown>) {
  return {
    id,
    day: TODAY,
    strategy: "orb",
    strategy_name: "Opening range breakout",
    side: "CE",
    symbol: "NIFTY22DEC2626200CE",
    label: "NIFTY 22 DEC 26200 CE",
    strike: "26200",
    expiry: "2026-12-22",
    reason: "Closed above the opening range high 26182",
    at_ts: ist(TODAY, 9, 55),
    valid_till: ist(TODAY, 10, 10),
    spot: "26188.40",
    stop_level: "26158.00",
    target_level: "26249.00",
    entry: "118.40",
    max_entry: "124.35",
    stop: "101.20",
    target: "153.10",
    status: "TARGET",
    exit_ts: ist(TODAY, 10, 48),
    exit_spot: "26249.00",
    exit_price: "153.10",
    r: "2.02",
    test: true,
    mine: { lots: 2, skip: "", order_id: 900 },
    token: `t${id}`,
    lot_size: 65,
    ...over,
  };
}

export function fnoBookMock(now: () => number = () => Date.now() / 1000, stops = 0) {
  let keep = false;
  const notes = new Map<number, { why: string; review: string }>();
  let paused = false;
  let shadow = true;
  const alerts: Record<string, boolean> = { orb: true };
  const testOff = new Set<string>();
  const taken = new Set<number>();
  const auto = new Set<string>();
  const watchTaken = new Set<number>();
  const why = (key: string, name: string, tier: string, reason: string) => ({ key, name, tier, reason });
  const trade = (ts: number, price: string, qty: number, over: Record<string, unknown> = {}) => ({ ts, price, qty, auto: false, exit: null, exit_ts: null, closed_by: null, charges: null, net: null, ...over });
  const watch = () => [
    {
      id: 38,
      at_ts: ist(TODAY, 11, 0),
      side: "CE",
      skipped: false,
      call_id: null,
      strategies: [why("ema_cross", "EMA 9/21 cross", "fail", "EMA 9 crossed above EMA 21")],
      valid_till: ist(TODAY, 11, 15),
      spot: "26180.00",
      stop_level: "26150.00",
      target_level: "26240.00",
      label: "NIFTY 22 DEC 26200 CE",
      entry: "80.00",
      max_entry: "84.00",
      stop: "66.00",
      target: "108.00",
      mine: { lots: 4, skip: "", order_id: 955, auto: true, trade: trade(ist(TODAY, 11, 5), "80.50", 130, { auto: true, exit: "107.50", exit_ts: ist(TODAY, 11, 44), closed_by: "TARGET", charges: "70.00", net: "3440.00" }) },
      token: "4100",
      lot_size: 65,
      status: "TARGET",
      exit_ts: ist(TODAY, 11, 42),
      exit_price: "108.00",
      r: "2.00",
      small: "3640.00",
    },
    {
      id: 41,
      at_ts: ist(TODAY, 13, 0),
      side: "CE",
      skipped: false,
      call_id: null,
      strategies: [
        why("vwap_reclaim", "VWAP reclaim", "near", "Back above VWAP after a dip below"),
        why("ema_cross", "EMA 9/21 cross", "fail", "EMA 9 crossed above EMA 21"),
      ],
      valid_till: Math.max(now() + 480, ist(TODAY, 13, 15)),
      spot: "26240.00",
      stop_level: "26211.00",
      target_level: "26292.00",
      label: "NIFTY 22 DEC 26250 CE",
      entry: "57.60",
      max_entry: "60.50",
      stop: "45.90",
      target: "83.40",
      mine: { lots: 4, skip: "", auto_note: watchTaken.has(41) ? "" : "Log in to Angel for the day.", order_id: watchTaken.has(41) ? 960 : null, trade: watchTaken.has(41) ? trade(ist(TODAY, 13, 8), "58.00", 260) : null },
      token: "4101",
      lot_size: 65,
    },
    {
      id: 40,
      at_ts: ist(TODAY, 13, 5),
      side: "PE",
      skipped: false,
      call_id: 12,
      strategies: [
        why("sweep", "Liquidity sweep (fake breakout)", "live", "Swept the day high 26262 and closed back below"),
        why("rejection", "Rejection wick at a level", "near", "Long upper wick at the day high"),
      ],
      valid_till: ist(TODAY, 13, 20),
      spot: "26231.10",
      stop_level: "26268.00",
      target_level: "26157.00",
      label: "NIFTY 22 DEC 26150 PE",
      entry: "92.60",
      max_entry: "97.25",
      stop: "76.40",
      target: "126.80",
      mine: { lots: 0, skip: "call", order_id: null },
    },
    {
      id: 39,
      at_ts: ist(TODAY, 12, 30),
      side: "PE",
      skipped: true,
      call_id: null,
      strategies: [why("macd_cross", "MACD cross", "fail", "MACD crossed below its signal line")],
      valid_till: Math.max(now() + 480, ist(TODAY, 12, 45)),
      spot: "26220.00",
      stop_level: "26250.00",
      target_level: "26170.00",
      label: "NIFTY 22 DEC 26200 PE",
      entry: null,
      max_entry: null,
      stop: null,
      target: null,
      mine: { lots: 0, skip: "against the trend", order_id: null },
    },
  ];
  const calls = () => {
    const open = call(12, {
      id: 12,
      strategy: "sweep",
      strategy_name: "Liquidity sweep (fake breakout)",
      side: "PE",
      symbol: "NIFTY22DEC2626150PE",
      label: "NIFTY 22 DEC 26150 PE",
      reason: "Swept the day high 26262 and closed back below",
      at_ts: ist(TODAY, 13, 5),
      valid_till: Math.max(now() + 480, ist(TODAY, 13, 20)),
      spot: "26231.10",
      stop_level: "26268.00",
      target_level: "26157.00",
      entry: "92.60",
      max_entry: "97.25",
      stop: "76.40",
      target: "126.80",
      status: "OPEN",
      exit_ts: null,
      exit_spot: null,
      exit_price: null,
      r: null,
      mine: { lots: 3, skip: "", order_id: taken.has(12) ? 950 : null, trade: taken.has(12) ? trade(ist(TODAY, 13, 12), "93.00", 130) : null },
    });
    return {
      calls: [open, call(11, { would: "4518.00", small: "4511.00" })],
      watch: watch(),
      score: { calls: 5, wins: 3, avg_r: "0.68", total_r: "3.40" },
      switches: [
        { key: "orb", name: "Opening range breakout", alerts: !!alerts.orb },
        { key: "sweep", name: "Liquidity sweep (fake breakout)", alerts: !!alerts.sweep },
        { key: "rejection", name: "Rejection wick at a level", alerts: !!alerts.rejection },
      ],
      paused,
      shadow,
      owner: true,
      today: TODAY,
      server_ts: Math.floor(now()),
      auto: [...auto],
      small_lots: 2,
    };
  };
  function calls_past() {
    return [
      call(9, { day: "2026-12-14", status: "STOP", r: "-1.00", exit_price: "106.93", label: "NIFTY 22 DEC 26150 PE", side: "PE", mine: { lots: 2, skip: "", order_id: null }, would: "-2236.00", small: "-1491.00" }),
      call(8, { day: "2026-12-11", r: "1.96", mine: { lots: 2, skip: "", order_id: 880, auto: true }, would: "4518.00", small: "4518.00" }),
      call(7, { day: "2026-12-10", status: "CLOSE", r: "0.42", mine: { lots: 1, skip: "", order_id: null }, would: "481.00", small: "962.00" }),
      call(6, { day: "2026-12-09", status: "STOP", r: "-1.00", mine: { lots: 0, skip: "Daily loss limit reached", order_id: null } }),
    ];
  }
  return {
    alerts,
    auto,
    testOff,
    summary: () => summary(stops, keep),
    keepTrading: (on: boolean) => {
      keep = on;
      return summary(stops, keep).rules;
    },
    journal: () => ({ trips: trips().map((t) => (notes.has(t.order_id) ? { ...t, note: notes.get(t.order_id)! } : t)) }),
    saveNote: (id: number, body: { why: string; review: string }) => {
      const n = { why: body.why.trim(), review: body.review.trim() };
      notes.set(id, n);
      return n;
    },
    calls,
    history: (from: string, to: string) => {
      const past = calls_past().map((c) => ({
        kind: "call",
        id: c.id,
        day: c.day,
        at_ts: c.at_ts,
        side: c.side,
        label: c.label,
        strategies: [why(c.strategy, c.strategy_name, "live", "")],
        entry: c.entry,
        stop: c.stop,
        target: c.target,
        lot_size: 65,
        status: c.status,
        exit_ts: c.exit_ts,
        exit_price: c.exit_price,
        r: c.r,
        small: (c as { small?: string }).small ?? null,
        test: c.test,
        trade: c.id === 8 ? trade(c.at_ts + 300, "116.00", 130, { auto: true, exit: "150.00", exit_ts: c.exit_ts, closed_by: "EXIT", charges: "80.00", net: "4340.00" }) : null,
      }));
      const watchPast = [
        { kind: "watch", id: 70, day: "2026-12-14", at_ts: ist("2026-12-14", 11, 0), side: "CE", label: "NIFTY 22 DEC 26300 CE", strategies: [why("vwap_reclaim", "VWAP reclaim", "near", ""), why("ema_cross", "EMA 9/21 cross", "fail", "")], entry: "80.00", stop: "70.00", target: "100.00", lot_size: 65, status: "TARGET", exit_ts: ist("2026-12-14", 11, 30), exit_price: "100.00", r: "2.00", small: "2600.00" },
      ];
      return { start: from, end: to, items: [...past, ...watchPast].filter((i) => i.day >= from && i.day <= to) };
    },
    take: (id: number) => {
      taken.add(id);
      return { order_id: 950 };
    },
    takeWatch: (id: number) => {
      watchTaken.add(id);
      return { order_id: 960 };
    },
    setAuto: (key: string, on: boolean) => {
      if (on) auto.add(key);
      else auto.delete(key);
      return calls();
    },
    pause: (on: boolean) => {
      paused = on;
      return calls();
    },
    shadow: (on: boolean) => {
      shadow = on;
      return calls();
    },
    setTesting: (key: string | null, on: boolean) => {
      for (const k of key ? [key] : ["orb", "sweep", "rejection"]) {
        if (on) testOff.delete(k);
        else testOff.add(k);
      }
      return { off: [...testOff] };
    },
    setAlert: (key: string, on: boolean) => {
      alerts[key] = on;
      return calls();
    },
  };
}
