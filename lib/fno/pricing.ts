/** Black-Scholes prices, Greeks and implied volatility for European index options: the same
 * maths as backend/fno/pricing/bs.py, so the browser can price live ticks itself. */

const YEAR_S = 365 * 24 * 3600;
const MIN_YEARS = 60 / YEAR_S; // never price with zero time left
const IST_OFFSET_MS = 330 * 60_000;

/** erfc with ~1e-15 relative error (W. J. Cody's rational approximations). */
export function erfc(x: number): number {
  const ax = Math.abs(x);
  let r: number;
  if (ax < 0.5) {
    const t = x * x;
    const top = (((0.185777706184603153 * t + 3.16112374387056560) * t + 113.864154151050156) * t + 377.485237685302021) * t + 3209.37758913846947;
    const bot = (((t + 23.6012909523441209) * t + 244.024637934444173) * t + 1282.61652607737228) * t + 2844.23683343917062;
    return 1 - (x * top) / bot;
  }
  if (ax < 4) {
    const top =
      (((((((2.15311535474403846e-8 * ax + 0.564188496988670089) * ax + 8.88314979438837594) * ax + 66.1191906371416295) * ax + 298.635138197400131) * ax + 881.952221241769090) * ax + 1712.04761263407058) * ax + 2051.07837782607147) * ax +
      1230.33935479799725;
    const bot =
      (((((((ax + 15.7449261107098347) * ax + 117.693950891312499) * ax + 537.181101862009858) * ax + 1621.38957456669019) * ax + 3290.79923573345963) * ax + 4362.61909014324716) * ax + 3439.36767414372164) * ax + 1230.33935480374942;
    r = (Math.exp(-ax * ax) * top) / bot;
  } else {
    const z = 1 / (ax * ax);
    const top = ((((0.0163153871373020978 * z + 0.305326634961232344) * z + 0.360344899949804439) * z + 0.125781726111229246) * z + 0.0160837851487422766) * z + 6.58749161529837803e-4;
    const bot = ((((z + 2.56852019228982242) * z + 1.87295284992346725) * z + 0.527905102951428412) * z + 0.0605183413124413191) * z + 0.00233520497626869185;
    r = (Math.exp(-ax * ax) / ax) * (1 / Math.sqrt(Math.PI) - (z * top) / bot);
  }
  return x < 0 ? 2 - r : r;
}

const cdf = (x: number) => 0.5 * erfc(-x / Math.SQRT2);
const pdf = (x: number) => Math.exp((-x * x) / 2) / Math.sqrt(2 * Math.PI);

/** Calendar time from `nowMs` to 15:30 IST on the expiry day ("2026-12-15"), in years. */
export function yearsTo(expiry: string, nowMs: number): number {
  const [y, m, d] = expiry.split("-").map(Number);
  const end = Date.UTC(y, m - 1, d, 15, 30) - IST_OFFSET_MS;
  return Math.max((end - nowMs) / 1000 / YEAR_S, MIN_YEARS);
}

function d1d2(spot: number, strike: number, t: number, vol: number, rate: number): [number, number] {
  const sq = vol * Math.sqrt(t);
  const d1 = (Math.log(spot / strike) + (rate + (vol * vol) / 2) * t) / sq;
  return [d1, d1 - sq];
}

export function price(spot: number, strike: number, t: number, vol: number, rate: number, call: boolean): number {
  const [d1, d2] = d1d2(spot, strike, t, vol, rate);
  const disc = strike * Math.exp(-rate * t);
  return call ? spot * cdf(d1) - disc * cdf(d2) : disc * cdf(-d2) - spot * cdf(-d1);
}

/** theta: premium change per calendar day; vega: per 1 volatility point. */
export type Greeks = { delta: number; gamma: number; theta: number; vega: number };

export function greeks(spot: number, strike: number, t: number, vol: number, rate: number, call: boolean): Greeks {
  const [d1, d2] = d1d2(spot, strike, t, vol, rate);
  const sqt = Math.sqrt(t);
  const disc = strike * Math.exp(-rate * t);
  const decay = (-spot * pdf(d1) * vol) / (2 * sqt);
  const carry = call ? -rate * disc * cdf(d2) : rate * disc * cdf(-d2);
  return {
    delta: call ? cdf(d1) : cdf(d1) - 1,
    gamma: pdf(d1) / (spot * vol * sqt),
    theta: (decay + carry) / 365,
    vega: (spot * pdf(d1) * sqt) / 100,
  };
}

/** The volatility that gives this premium (bisection); null when none can (e.g. below intrinsic). */
export function impliedVol(premium: number, spot: number, strike: number, t: number, rate: number, call: boolean): number | null {
  let lo = 0.005;
  let hi = 4.0;
  if (premium <= price(spot, strike, t, lo, rate, call) || premium >= price(spot, strike, t, hi, rate, call)) return null;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (price(spot, strike, t, mid, rate, call) < premium) lo = mid;
    else hi = mid;
    if (hi - lo < 1e-7) break;
  }
  return (lo + hi) / 2;
}
