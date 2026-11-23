/** Chart indicators on plain numbers (display only; backtests use Decimal on the server). */

export type Point = { time: number; value: number };

export function sma(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = [];
  let sum = 0;
  values.forEach((v, i) => {
    sum += v;
    if (i >= period) sum -= values[i - period];
    out.push(i >= period - 1 ? sum / period : null);
  });
  return out;
}

/** EMA seeded with the SMA of the first `period` values. */
export function ema(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = [];
  const k = 2 / (period + 1);
  let prev: number | null = null;
  values.forEach((v, i) => {
    if (i < period - 1) {
      out.push(null);
      return;
    }
    if (prev === null) {
      prev = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
    } else {
      prev = v * k + prev * (1 - k);
    }
    out.push(prev);
  });
  return out;
}

/** Wilder's RSI. */
export function rsi(values: number[], period = 14): (number | null)[] {
  const out: (number | null)[] = values.map(() => null);
  if (values.length <= period) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = values[i] - values[i - 1];
    gain += Math.max(d, 0);
    loss += Math.max(-d, 0);
  }
  gain /= period;
  loss /= period;
  out[period] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  for (let i = period + 1; i < values.length; i++) {
    const d = values[i] - values[i - 1];
    gain = (gain * (period - 1) + Math.max(d, 0)) / period;
    loss = (loss * (period - 1) + Math.max(-d, 0)) / period;
    out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  }
  return out;
}

export function bollinger(values: number[], period = 20, mult = 2) {
  const mid = sma(values, period);
  const upper: (number | null)[] = [];
  const lower: (number | null)[] = [];
  values.forEach((_, i) => {
    const m = mid[i];
    if (m === null) {
      upper.push(null);
      lower.push(null);
      return;
    }
    const win = values.slice(i - period + 1, i + 1);
    const sd = Math.sqrt(win.reduce((a, v) => a + (v - m) ** 2, 0) / period);
    upper.push(m + mult * sd);
    lower.push(m - mult * sd);
  });
  return { mid, upper, lower };
}

/** EMA over a series with leading nulls (seeded with the SMA of the first valid values). */
function emaFrom(values: (number | null)[], period: number): (number | null)[] {
  const start = values.findIndex((v) => v !== null);
  const out: (number | null)[] = values.map(() => null);
  if (start < 0) return out;
  const tail = ema(values.slice(start) as number[], period);
  tail.forEach((v, i) => (out[start + i] = v));
  return out;
}

const diff = (a: (number | null)[], b: (number | null)[]) =>
  a.map((x, i) => (x !== null && b[i] !== null ? x - (b[i] as number) : null));

export function macd(values: number[], fast = 12, slow = 26, signal = 9) {
  const line = diff(ema(values, fast), ema(values, slow));
  const sig = emaFrom(line, signal);
  return { macd: line, signal: sig, hist: diff(line, sig) };
}

type Hlc = { high: number; low: number; close: number };

export function trueRange(bars: Hlc[]): number[] {
  return bars.map((b, i) =>
    i === 0
      ? b.high - b.low
      : Math.max(b.high - b.low, Math.abs(b.high - bars[i - 1].close), Math.abs(b.low - bars[i - 1].close)),
  );
}

/** Wilder's moving average (alpha = 1/n), seeded with the SMA. */
function rma(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = values.map(() => null);
  if (values.length < period) return out;
  let prev = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  out[period - 1] = prev;
  for (let i = period; i < values.length; i++) {
    prev += (values[i] - prev) / period;
    out[i] = prev;
  }
  return out;
}

export function atr(bars: Hlc[], period = 14): (number | null)[] {
  return rma(trueRange(bars), period);
}

/** Supertrend (TradingView rules); `up` is true while price is above the line. */
export function supertrend(bars: Hlc[], period = 10, mult = 3) {
  const a = atr(bars, period);
  const line: (number | null)[] = bars.map(() => null);
  const up: (boolean | null)[] = bars.map(() => null);
  let fu = 0;
  let fl = 0;
  let trendUp = false;
  let started = false;
  bars.forEach((b, i) => {
    const ai = a[i];
    if (ai === null) return;
    const mid = (b.high + b.low) / 2;
    const bu = mid + mult * ai;
    const bl = mid - mult * ai;
    if (!started) {
      fu = bu;
      fl = bl;
      started = true;
      trendUp = false;
    } else {
      const pc = bars[i - 1].close;
      fu = bu < fu || pc > fu ? bu : fu;
      fl = bl > fl || pc < fl ? bl : fl;
      if (trendUp && b.close < fl) trendUp = false;
      else if (!trendUp && b.close > fu) trendUp = true;
    }
    line[i] = trendUp ? fl : fu;
    up[i] = trendUp;
  });
  return { line, up };
}

type Hlcv = { time: number; high: number; low: number; close: number; volume: number };

/** VWAP that resets each IST trading day (for intraday candles). */
export function vwap(bars: Hlcv[]): (number | null)[] {
  let day = "";
  let pv = 0;
  let vol = 0;
  return bars.map((b) => {
    const d = new Date((b.time + 19800) * 1000).toISOString().slice(0, 10);
    if (d !== day) {
      day = d;
      pv = 0;
      vol = 0;
    }
    const typical = (b.high + b.low + b.close) / 3;
    pv += typical * b.volume;
    vol += b.volume;
    return vol > 0 ? pv / vol : null;
  });
}

export function toPoints(times: number[], values: (number | null)[]): Point[] {
  const out: Point[] = [];
  values.forEach((v, i) => {
    if (v !== null && Number.isFinite(v)) out.push({ time: times[i], value: v });
  });
  return out;
}

// ---- More studies for the pro chart (TradingView formulas). ----

export type Num = number | null;
export type Bar = { time: number; open: number; high: number; low: number; close: number; volume: number };

/** Exponential smoothing over a series with leading nulls, seeded with an SMA (EMA: 2/(n+1), RMA: 1/n). */
export function smooth(values: Num[], period: number, alpha: number): Num[] {
  const out: Num[] = values.map(() => null);
  const start = values.findIndex((v) => v !== null);
  if (start < 0 || values.length - start < period) return out;
  let prev = 0;
  for (let i = start; i < start + period; i++) prev += values[i] ?? 0;
  prev /= period;
  out[start + period - 1] = prev;
  for (let i = start + period; i < values.length; i++) {
    const v = values[i];
    if (v === null) continue;
    prev += alpha * (v - prev);
    out[i] = prev;
  }
  return out;
}

export const emaN = (v: Num[], n: number) => smooth(v, n, 2 / (n + 1));
export const rmaN = (v: Num[], n: number) => smooth(v, n, 1 / n);

/** Rolling window helper over a nullable series: fn gets the last n values once all are present. */
function rolling(values: Num[], n: number, fn: (win: number[], i: number) => number): Num[] {
  return values.map((_, i) => {
    if (i < n - 1) return null;
    const win = values.slice(i - n + 1, i + 1);
    if (win.some((v) => v === null)) return null;
    return fn(win as number[], i);
  });
}

export const smaN = (v: Num[], n: number) => rolling(v, n, (w) => w.reduce((a, b) => a + b, 0) / n);

export function wma(v: Num[], n: number): Num[] {
  const denom = (n * (n + 1)) / 2;
  return rolling(v, n, (w) => w.reduce((a, b, j) => a + b * (j + 1), 0) / denom);
}

export function hma(v: Num[], n: number): Num[] {
  const half = wma(v, Math.max(1, Math.floor(n / 2)));
  const full = wma(v, n);
  return wma(diff(half.map((x) => (x === null ? null : 2 * x)), full), Math.max(1, Math.round(Math.sqrt(n))));
}

export function vwma(bars: Bar[], src: number[], n: number): Num[] {
  return bars.map((_, i) => {
    if (i < n - 1) return null;
    let pv = 0;
    let vol = 0;
    for (let j = i - n + 1; j <= i; j++) {
      pv += src[j] * bars[j].volume;
      vol += bars[j].volume;
    }
    return vol > 0 ? pv / vol : null;
  });
}

export type MaType = "SMA" | "EMA" | "WMA" | "RMA";
export function ma(type: MaType, v: Num[], n: number): Num[] {
  if (type === "EMA") return emaN(v, n);
  if (type === "WMA") return wma(v, n);
  if (type === "RMA") return rmaN(v, n);
  return smaN(v, n);
}

export const stdev = (v: Num[], n: number) =>
  rolling(v, n, (w) => {
    const m = w.reduce((a, b) => a + b, 0) / n;
    return Math.sqrt(w.reduce((a, b) => a + (b - m) ** 2, 0) / n);
  });

export const highest = (v: Num[], n: number) => rolling(v, n, (w) => Math.max(...w));
export const lowest = (v: Num[], n: number) => rolling(v, n, (w) => Math.min(...w));
const sum = (v: Num[], n: number) => rolling(v, n, (w) => w.reduce((a, b) => a + b, 0));

export type Source = "close" | "open" | "high" | "low" | "hl2" | "hlc3" | "ohlc4";
export function source(bars: Bar[], s: Source): number[] {
  return bars.map((b) => {
    if (s === "hl2") return (b.high + b.low) / 2;
    if (s === "hlc3") return (b.high + b.low + b.close) / 3;
    if (s === "ohlc4") return (b.open + b.high + b.low + b.close) / 4;
    return b[s];
  });
}

/** Stochastic %K raw value of src against the high/low range of the last n bars. */
function stochRaw(src: Num[], hi: Num[], lo: Num[], n: number): Num[] {
  const hh = highest(hi, n);
  const ll = lowest(lo, n);
  return src.map((v, i) => {
    const h = hh[i];
    const l = ll[i];
    if (v === null || h === null || l === null) return null;
    return h === l ? 0 : (100 * (v - l)) / (h - l);
  });
}

export function stochastic(bars: Bar[], kLen = 14, kSmooth = 1, dSmooth = 3) {
  const k = smaN(stochRaw(source(bars, "close"), source(bars, "high"), source(bars, "low"), kLen), kSmooth);
  return { k, d: smaN(k, dSmooth) };
}

export function stochRsi(src: number[], rsiLen = 14, stochLen = 14, kSmooth = 3, dSmooth = 3) {
  const r = rsi(src, rsiLen);
  const k = smaN(stochRaw(r, r, r, stochLen), kSmooth);
  return { k, d: smaN(k, dSmooth) };
}

export function cci(src: number[], n = 20): Num[] {
  return rolling(src, n, (w) => {
    const m = w.reduce((a, b) => a + b, 0) / n;
    const md = w.reduce((a, b) => a + Math.abs(b - m), 0) / n;
    return md === 0 ? 0 : (w[n - 1] - m) / (0.015 * md);
  });
}

export function williamsR(bars: Bar[], n = 14): Num[] {
  const hh = highest(source(bars, "high"), n);
  const ll = lowest(source(bars, "low"), n);
  return bars.map((b, i) => {
    const h = hh[i];
    const l = ll[i];
    if (h === null || l === null) return null;
    return h === l ? 0 : (100 * (b.close - h)) / (h - l);
  });
}

export function mfi(bars: Bar[], n = 14): Num[] {
  const tp = source(bars, "hlc3");
  const up: Num[] = tp.map((v, i) => (i === 0 ? null : v > tp[i - 1] ? v * bars[i].volume : 0));
  const dn: Num[] = tp.map((v, i) => (i === 0 ? null : v < tp[i - 1] ? v * bars[i].volume : 0));
  const u = sum(up, n);
  const d = sum(dn, n);
  return u.map((x, i) => {
    const y = d[i];
    if (x === null || y === null) return null;
    return y === 0 ? 100 : 100 - 100 / (1 + x / y);
  });
}

export function obv(bars: Bar[]): number[] {
  let total = 0;
  return bars.map((b, i) => {
    if (i > 0) total += b.close > bars[i - 1].close ? b.volume : b.close < bars[i - 1].close ? -b.volume : 0;
    return total;
  });
}

export const roc = (src: number[], n = 9): Num[] =>
  src.map((v, i) => (i < n || src[i - n] === 0 ? null : (100 * (v - src[i - n])) / src[i - n]));

export const momentum = (src: number[], n = 10): Num[] => src.map((v, i) => (i < n ? null : v - src[i - n]));

/** DMI / ADX (Wilder). */
export function dmi(bars: Bar[], diLen = 14, adxLen = 14) {
  const plusDm: Num[] = [null];
  const minusDm: Num[] = [null];
  const tr: Num[] = [null];
  for (let i = 1; i < bars.length; i++) {
    const up = bars[i].high - bars[i - 1].high;
    const down = bars[i - 1].low - bars[i].low;
    plusDm.push(up > down && up > 0 ? up : 0);
    minusDm.push(down > up && down > 0 ? down : 0);
    const pc = bars[i - 1].close;
    tr.push(Math.max(bars[i].high - bars[i].low, Math.abs(bars[i].high - pc), Math.abs(bars[i].low - pc)));
  }
  const trur = rmaN(tr, diLen);
  const pRma = rmaN(plusDm, diLen);
  const mRma = rmaN(minusDm, diLen);
  const plus = trur.map((t, i) => (t === null || pRma[i] === null || t === 0 ? null : (100 * pRma[i]!) / t));
  const minus = trur.map((t, i) => (t === null || mRma[i] === null || t === 0 ? null : (100 * mRma[i]!) / t));
  const dx = plus.map((p, i) => {
    const m = minus[i];
    if (p === null || m === null) return null;
    return Math.abs(p - m) / (p + m === 0 ? 1 : p + m);
  });
  const adx = rmaN(dx, adxLen).map((v) => (v === null ? null : 100 * v));
  return { plus, minus, adx };
}

export function aroon(bars: Bar[], n = 14) {
  const up: Num[] = [];
  const down: Num[] = [];
  bars.forEach((_, i) => {
    if (i < n) {
      up.push(null);
      down.push(null);
      return;
    }
    let hi = i;
    let lo = i;
    for (let j = i - n; j <= i; j++) {
      if (bars[j].high >= bars[hi].high) hi = j;
      if (bars[j].low <= bars[lo].low) lo = j;
    }
    up.push((100 * (n - (i - hi))) / n);
    down.push((100 * (n - (i - lo))) / n);
  });
  return { up, down };
}

const moneyFlowVolume = (b: Bar) => (b.high === b.low ? 0 : ((2 * b.close - b.low - b.high) / (b.high - b.low)) * b.volume);

export function accDist(bars: Bar[]): number[] {
  let total = 0;
  return bars.map((b) => (total += moneyFlowVolume(b)));
}

export function cmf(bars: Bar[], n = 20): Num[] {
  const mfv = sum(bars.map(moneyFlowVolume), n);
  const vol = sum(
    bars.map((b) => b.volume),
    n,
  );
  return mfv.map((x, i) => (x === null || !vol[i] ? null : x / vol[i]!));
}

export function awesome(bars: Bar[], fast = 5, slow = 34): Num[] {
  const hl2 = source(bars, "hl2");
  return diff(smaN(hl2, fast), smaN(hl2, slow));
}

/** Parabolic SAR (Wilder). */
export function psar(bars: Bar[], start = 0.02, inc = 0.02, max = 0.2): Num[] {
  const out: Num[] = bars.map(() => null);
  if (bars.length < 2) return out;
  let up = bars[1].close >= bars[0].close;
  let sar = up ? bars[0].low : bars[0].high;
  let ep = up ? bars[1].high : bars[1].low;
  let af = start;
  out[1] = sar;
  for (let i = 2; i < bars.length; i++) {
    sar += af * (ep - sar);
    const b = bars[i];
    if (up) {
      sar = Math.min(sar, bars[i - 1].low, bars[i - 2].low);
      if (b.low < sar) {
        up = false;
        sar = ep;
        ep = b.low;
        af = start;
      } else if (b.high > ep) {
        ep = b.high;
        af = Math.min(af + inc, max);
      }
    } else {
      sar = Math.max(sar, bars[i - 1].high, bars[i - 2].high);
      if (b.high > sar) {
        up = true;
        sar = ep;
        ep = b.high;
        af = start;
      } else if (b.low < ep) {
        ep = b.low;
        af = Math.min(af + inc, max);
      }
    }
    out[i] = sar;
  }
  return out;
}

/** Highest high / lowest low of the trailing 52 weeks (by date, works on any candle size). */
export function yearRange(bars: Bar[]) {
  const hi: Num[] = [];
  const lo: Num[] = [];
  let start = 0;
  bars.forEach((b, i) => {
    while (b.time - bars[start].time > 365 * 86400) start++;
    let h = -Infinity;
    let l = Infinity;
    for (let j = start; j <= i; j++) {
      h = Math.max(h, bars[j].high);
      l = Math.min(l, bars[j].low);
    }
    hi.push(h);
    lo.push(l);
  });
  return { hi, lo };
}
