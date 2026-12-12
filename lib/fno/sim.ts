/** Market simulator: a packed past day (GET /api/fno/sim/day) replayed in the browser.
 * Prices follow the same rules as backend/fno/sim/pricing.py, so the page shows what the
 * simulator wallet fills at: the index moves through each 1-minute candle open -> low -> high
 * -> close (open -> high -> low -> close when it falls) at 0 / 20 / 40 / 60 s, and an option is
 * Black-Scholes on that with the minute's volatility, rounded to the 0.05 tick. */

import type { ApiCandle } from "@/lib/api";
import type { FnoLevels } from "./levels";
import type {
  ChainRow,
  FnoChart,
  LiveSnapshot,
  OptionSide,
  Price,
} from "./live";
import { greeks, price as bsPrice, yearsTo } from "./pricing";
import { EXCHANGE, type Tick } from "@/lib/relay/packet";
import { liveSnapshot } from "./tick-chain";

/** [ts, o, h, l, c] in paise (5m history and futures add volume). */
export type PaiseBar = number[];

export type SimOption = {
  token: string;
  symbol: string;
  strike: number;
  opt: "CE" | "PE";
  real: boolean;
  prev: number | null;
  /** volatility per minute (recorded days); null: the day's estimate from India VIX */
  iv: (number | null)[] | null;
  /** open interest per 5-minute slot (recorded days; bhavcopy days: eased) */
  oi: number[] | null;
  /** the day's real low / high in paise (bhavcopy days): premiums stay inside */
  hl?: [number, number] | null;
};

export type SimLevels = FnoLevels & { at: number };

export type SimPayload = {
  v: number;
  day: string;
  underlying: string;
  label: string;
  index_token: string;
  vix_token: string;
  rate: number;
  open_ts: number;
  close_ts: number;
  square_off_ts: number;
  expiry: string;
  lot_size: number;
  step: number;
  estimated: boolean;
  /** recorded: real 5-minute prices; bhav: NSE's daily open/close + model; model: estimated */
  source?: "recorded" | "bhav" | "model";
  spot_prev: number | null;
  minutes: PaiseBar[];
  history: PaiseBar[];
  vix_prev: number | null;
  vix: PaiseBar[];
  future: {
    token: string;
    symbol: string;
    expiry: string;
    prev: number | null;
    minutes: PaiseBar[];
  } | null;
  iv: number[];
  options: SimOption[];
  levels: SimLevels[];
};

export type SimDays = {
  days: string[];
  real_from: string | null;
  bhav_from: string | null;
};

export const SPEEDS = [1, 5, 20, 60] as const;
export type Speed = (typeof SPEEDS)[number];

const STEP_S = 20;
const BAR_S = 300;
const AROUND = 10;

const rs = (p: number) => p / 100;
const money = (v: number) => v.toFixed(2);

/** The price `sec` seconds into a minute [ts, o, h, l, c] (paise in, rupees out). */
export function spotAt(m: PaiseBar, sec: number): number {
  const [, o, h, l, c] = m.map(rs);
  const pts = c >= o ? [o, l, h, c] : [o, h, l, c];
  const s = Math.min(Math.max(sec, 0), 60);
  const i = Math.min(Math.floor(s / STEP_S), 2);
  const frac = (s - i * STEP_S) / STEP_S;
  return pts[i] + (pts[i + 1] - pts[i]) * frac;
}

export function tickRound(p: number): number {
  return Math.max(Math.floor(p * 20 + 0.5), 1) / 20;
}

export function premium(
  spot: number,
  strike: number,
  expiry: string,
  minuteTs: number,
  iv: number,
  rate: number,
  call: boolean,
): number {
  return tickRound(
    bsPrice(spot, strike, yearsTo(expiry, minuteTs * 1000), iv, rate, call),
  );
}

/** Kept inside the day's real low / high when known (rupees). */
export function clamp(
  p: number,
  hl: [number, number] | null | undefined,
): number {
  return hl ? Math.min(Math.max(p, rs(hl[0])), rs(hl[1])) : p;
}

/** The index of the last element whose ts <= `ts` (0 before the first). */
function lastAtOrBefore(bars: PaiseBar[], ts: number): number {
  let lo = 0;
  let hi = bars.length - 1;
  if (hi < 0 || ts < bars[0][0]) return 0;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (bars[mid][0] <= ts) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function change(ltp: number, prev: number | null): Price {
  const p = prev ?? ltp;
  return {
    ltp: money(ltp),
    prev: money(p),
    change: money(ltp - p),
    change_pct: p ? money(((ltp - p) / p) * 100) : null,
  };
}

/** Group bars (rupee or paise, [ts, o, h, l, c, v?]) into candles of `len` seconds from 09:15. */
export function group(bars: PaiseBar[], len: number): PaiseBar[] {
  const out: PaiseBar[] = [];
  for (const b of bars) {
    const day = Math.floor((b[0] + 19800) / 86400) * 86400 - 19800;
    const open = day + 33300; // 09:15 IST
    const start = open + Math.floor((b[0] - open) / len) * len;
    const last = out.at(-1);
    if (last && last[0] === start) {
      last[2] = Math.max(last[2], b[2]);
      last[3] = Math.min(last[3], b[3]);
      last[4] = b[4];
      last[5] = (last[5] ?? 0) + (b[5] ?? 0);
    } else out.push([start, b[1], b[2], b[3], b[4], b[5] ?? 0]);
  }
  return out;
}

const candle = (b: PaiseBar): ApiCandle => ({
  t: b[0],
  o: money(rs(b[1])),
  h: money(rs(b[2])),
  l: money(rs(b[3])),
  c: money(rs(b[4])),
  v: b[5] ?? 0,
});

export class SimDay {
  readonly p: SimPayload;
  readonly byToken: Map<string, SimOption>;
  private minuteCache = new Map<string, number[]>();

  constructor(p: SimPayload) {
    this.p = p;
    this.byToken = new Map(p.options.map((o) => [o.token, o]));
  }

  minuteIndex(ts: number): number {
    return lastAtOrBefore(this.p.minutes, ts);
  }

  spot(ts: number): number {
    const m = this.p.minutes[this.minuteIndex(ts)];
    return spotAt(m, ts - m[0]);
  }

  private iv(o: SimOption, i: number): number {
    return o.iv?.[i] ?? this.p.iv[i];
  }

  optionPrice(token: string, ts: number): number | null {
    const o = this.byToken.get(token);
    if (!o) return null;
    const i = this.minuteIndex(ts);
    const m = this.p.minutes[i];
    return clamp(
      premium(
        spotAt(m, ts - m[0]),
        o.strike,
        this.p.expiry,
        m[0],
        this.iv(o, i),
        this.p.rate,
        o.opt === "CE",
      ),
      o.hl,
    );
  }

  /** The option's minute candle in paise: [ts, o, h, l, c]. */
  private optionMinute(o: SimOption, i: number): number[] {
    const key = `${o.token}:${i}`;
    const hit = this.minuteCache.get(key);
    if (hit) return hit;
    const m = this.p.minutes[i];
    const [o_, a, b, c] = [m[1], m[2], m[3], m[4]].map((x) =>
      clamp(
        premium(
          rs(x),
          o.strike,
          this.p.expiry,
          m[0],
          this.iv(o, i),
          this.p.rate,
          o.opt === "CE",
        ),
        o.hl,
      ),
    );
    const out = [m[0], o_, Math.max(a, b), Math.min(a, b), c].map((x, j) =>
      j === 0 ? x : Math.round(x * 100),
    );
    this.minuteCache.set(key, out);
    return out;
  }

  vix(ts: number): number | null {
    const bars = this.p.vix;
    if (!bars.length || ts < bars[0][0])
      return this.p.vix_prev === null ? null : rs(this.p.vix_prev);
    const b = bars[lastAtOrBefore(bars, ts)];
    const frac = Math.min((ts - b[0]) / BAR_S, 1);
    return rs(b[1] + (b[4] - b[1]) * frac);
  }

  future(ts: number): number | null {
    const f = this.p.future;
    if (!f?.minutes.length) return null;
    const m = f.minutes[lastAtOrBefore(f.minutes, ts)];
    return spotAt(m, ts - m[0]);
  }

  /** OI of the last finished 5-minute slot. */
  oi(o: SimOption, ts: number): number {
    if (!o.oi?.length) return 0;
    const slot = Math.floor((ts - this.p.open_ts) / BAR_S) - 1;
    return slot < 0 ? 0 : o.oi[Math.min(slot, o.oi.length - 1)];
  }

  levels(ts: number): FnoLevels | undefined {
    let found: SimLevels | undefined;
    for (const l of this.p.levels) {
      if (l.at > ts) break;
      found = l;
    }
    if (!found) return undefined;
    const { at: _at, ...rest } = found;
    void _at;
    return rest;
  }

  /** Nifty candles up to `ts`: the sessions before (5m) and today's minutes grouped, the
   * current candle included as far as it has formed. */
  indexCandles(ts: number, len: number): ApiCandle[] {
    const i = this.minuteIndex(ts);
    const today = this.p.minutes.slice(0, i);
    const m = this.p.minutes[i];
    const sec = ts - m[0];
    if (sec > 0) {
      // the part of the minute's path already travelled: open, the turns passed, the price now
      const now = Math.round(spotAt(m, sec) * 100);
      const turns = m[4] >= m[1] ? [m[3], m[2]] : [m[2], m[3]];
      const pts = [
        m[1],
        ...turns.slice(0, Math.min(2, Math.floor(sec / STEP_S))),
        now,
      ];
      today.push([m[0], m[1], Math.max(...pts), Math.min(...pts), now, 0]);
    }
    const hist = len === BAR_S ? this.p.history : group(this.p.history, len);
    return [...hist, ...group(today, len)].map(candle);
  }

  /** One option's chart up to `ts` (today only: the simulator has no earlier option prices). */
  optionChart(token: string, ts: number): FnoChart | undefined {
    const o = this.byToken.get(token);
    if (!o) return undefined;
    const i = this.minuteIndex(ts);
    const mins = Array.from({ length: i }, (_, j) => this.optionMinute(o, j));
    const ltp = this.optionPrice(token, ts);
    if (ltp !== null)
      mins.push([
        this.p.minutes[i][0],
        ...[ltp, ltp, ltp, ltp].map((x) => Math.round(x * 100)),
      ]);
    const bars = group(mins, BAR_S);
    const call = o.opt === "CE";
    const greekAt = (b: PaiseBar) => {
      const end = Math.min(b[0] + BAR_S - 60, ts);
      const k = this.minuteIndex(end);
      const vol = this.iv(o, k);
      const g = greeks(
        this.spot(end),
        o.strike,
        yearsTo(this.p.expiry, this.p.minutes[k][0] * 1000),
        vol,
        this.p.rate,
        call,
      );
      return {
        t: b[0],
        iv: Math.round(vol * 10000) / 100,
        delta: Math.round(g.delta * 10000) / 10000,
        theta: Math.round(g.theta * 100) / 100,
      };
    };
    return {
      token,
      kind: o.opt,
      candles: bars.map(candle),
      oi: o.oi
        ? bars.map((b) => ({ t: b[0], v: this.oi(o, b[0] + BAR_S) }))
        : [],
      greeks: bars.map(greekAt),
    };
  }

  /** The live-page snapshot at `ts`: chain of ATM +/- 10 strikes, Greeks and summary. */
  snapshot(ts: number): LiveSnapshot {
    const p = this.p;
    const spot = this.spot(ts);
    const atm = Math.round(spot / p.step) * p.step;
    const strikes = [...new Set(p.options.map((o) => o.strike))]
      .filter((k) => Math.abs(k - atm) <= AROUND * p.step)
      .sort((a, b) => a - b);
    const side = (k: number, opt: "CE" | "PE"): OptionSide | null => {
      const o = p.options.find((x) => x.strike === k && x.opt === opt);
      if (!o) return null;
      const ltp = this.optionPrice(o.token, ts) ?? 0;
      const prev = o.prev === null ? ltp : rs(o.prev);
      return {
        token: o.token,
        symbol: o.symbol,
        ltp: money(ltp),
        prev: money(prev),
        change_pct: null,
        oi: this.oi(o, ts),
        volume: 0,
        bid: null,
        ask: null,
        iv: null,
        delta: null,
        gamma: null,
        theta: null,
        vega: null,
      };
    };
    const rows: ChainRow[] = strikes.map((k) => ({
      strike: money(k),
      ce: side(k, "CE"),
      pe: side(k, "PE"),
    }));
    const fut = p.future && this.future(ts);
    const vix = this.vix(ts);
    const base: LiveSnapshot = {
      underlying: p.underlying,
      label: p.label,
      index_token: p.index_token,
      vix_token: p.vix_token,
      rate: p.rate,
      time_ist: "",
      spot: change(spot, p.spot_prev === null ? null : rs(p.spot_prev)),
      future:
        p.future && fut
          ? {
              ...change(fut, p.future.prev === null ? null : rs(p.future.prev)),
              symbol: p.future.symbol,
              expiry: p.future.expiry,
              basis: money(fut - spot),
              token: p.future.token,
            }
          : null,
      vix:
        vix === null
          ? null
          : change(vix, p.vix_prev === null ? null : rs(p.vix_prev)),
      lot_size: p.lot_size,
      strike_step: money(p.step),
      expiries: [
        {
          date: p.expiry,
          days: Math.max(
            0,
            Math.round((Date.parse(p.expiry) - Date.parse(p.day)) / 86_400_000),
          ),
          monthly: false,
        },
      ],
      expiry: p.expiry,
      rows,
      atm: null,
      pcr: null,
      max_pain: null,
      support: null,
      resistance: null,
      straddle: null,
      atm_iv: null,
      depth: null,
      timing: { db_ms: 0, angel_ms: 0, calc_ms: 0 },
    };
    // the shared re-pricing works out IV, Greeks, PCR, max pain, straddle from these prices
    const ticks = new Map<string, Tick>();
    const put = (exchange: number, token: string, ltp: number, oi?: number) =>
      ticks.set(`${exchange}:${token}`, {
        mode: 3,
        exchange,
        token,
        at: ts * 1000,
        ltp,
        oi,
      });
    put(EXCHANGE.nse_cm, p.index_token, spot);
    for (const r of rows)
      for (const s of [r.ce, r.pe])
        if (s) put(EXCHANGE.nse_fo, s.token, Number(s.ltp), s.oi);
    return liveSnapshot(
      base,
      (ex, tok) => ticks.get(`${ex}:${tok}`),
      ts * 1000,
    );
  }
}

// ---------- the clock ----------

/** "10:32:05" for epoch seconds, in IST. */
export function clockLabel(ts: number): string {
  return new Date(ts * 1000).toLocaleTimeString("en-GB", {
    timeZone: "Asia/Kolkata",
    hour12: false,
  });
}

/** Epoch seconds of HH:MM IST on the replayed day. */
export function timeOnDay(
  p: Pick<SimPayload, "open_ts">,
  hhmm: string,
): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  const minutes = Number(m[1]) * 60 + Number(m[2]);
  return p.open_ts + (minutes - (9 * 60 + 15)) * 60;
}

/** The next clock reading: moves `realMs` x speed, never past the close. */
export function step(
  ts: number,
  realMs: number,
  speed: number,
  close: number,
): number {
  return Math.min(close, ts + (realMs * speed) / 1000);
}

/** "Tue 09 Dec 2025". */
export function dayLabel(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}
