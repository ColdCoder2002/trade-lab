/** Indicator catalogue for the pro chart: inputs, plots, levels and how to compute them. */

import {
  accDist,
  aroon,
  atr,
  awesome,
  bollinger,
  cci,
  cmf,
  dmi,
  highest,
  hma,
  lowest,
  ma,
  macd,
  mfi,
  momentum,
  obv,
  psar,
  roc,
  rsi,
  smaN,
  source,
  stochastic,
  stochRsi,
  supertrend,
  trueRange,
  vwap,
  vwma,
  williamsR,
  yearRange,
  emaN,
  type Bar,
  type MaType,
  type Num,
  type Source,
} from "@/lib/indicators/indicators";

export type InputValue = number | string;
export type InputDef =
  | { key: string; label: string; type: "int" | "float"; default: number; min: number; max: number; step?: number }
  | { key: string; label: string; type: "source"; default: Source }
  | { key: string; label: string; type: "select"; default: string; options: string[] };

export type PlotKind = "line" | "histogram" | "dots" | "step";
export type PlotDef = {
  key: string;
  label: string;
  kind: PlotKind;
  color: string;
  /** Second colour: falling / negative bars of a histogram. */
  color2?: string;
  /** How a histogram picks color vs color2. */
  colorBy?: "sign" | "candle" | "rising";
  width?: number;
  hidden?: boolean;
};
export type LevelDef = { key: string; label: string; value: number; color: string };

export type StudyDef = {
  id: string;
  name: string;
  /** Short name in the legend, e.g. "RSI". */
  short: string;
  /** Extra words for search ("rsi", "ma"). */
  tags?: string;
  overlay: boolean;
  inputs: InputDef[];
  plots: PlotDef[];
  levels?: LevelDef[];
  /** Shade between the first and last level (TradingView "background"). */
  band?: string;
  intradayOnly?: boolean;
  compute: (bars: Bar[], v: Record<string, InputValue>) => Record<string, Num[]>;
};

export type PlotStyle = { visible: boolean; color: string; color2?: string; width: number; line: "solid" | "dashed" | "dotted" };
export type LevelStyle = { visible: boolean; value: number; color: string; width: number; line: "solid" | "dashed" | "dotted" };
export type Timeframes = { minutes: boolean; hours: boolean; days: boolean; weeks: boolean; months: boolean };

export type StudyInstance = {
  uid: string;
  def: string;
  inputs: Record<string, InputValue>;
  plots: Record<string, PlotStyle>;
  levels: Record<string, LevelStyle>;
  band: { visible: boolean; color: string } | null;
  hidden: boolean;
  show: Timeframes;
};

const SOURCES: Source[] = ["close", "open", "high", "low", "hl2", "hlc3", "ohlc4"];
export const SOURCE_OPTIONS = SOURCES;
const MA_TYPES: MaType[] = ["SMA", "EMA", "WMA", "RMA"];

const n = (key: string, label: string, def: number, min = 1, max = 500): InputDef => ({
  key,
  label,
  type: "int",
  default: def,
  min,
  max,
});
const f = (key: string, label: string, def: number, min: number, max: number, step: number): InputDef => ({
  key,
  label,
  type: "float",
  default: def,
  min,
  max,
  step,
});
const src = (def: Source = "close"): InputDef => ({ key: "source", label: "Source", type: "source", default: def });
const maType = (key: string, label: string, def: MaType): InputDef => ({
  key,
  label,
  type: "select",
  default: def,
  options: [...MA_TYPES],
});
const line = (key: string, label: string, color: string, extra: Partial<PlotDef> = {}): PlotDef => ({
  key,
  label,
  kind: "line",
  color,
  ...extra,
});
const lvl = (key: string, label: string, value: number, color = "#787b86"): LevelDef => ({ key, label, value, color });

const num = (v: Record<string, InputValue>, k: string) => Number(v[k]);
const str = (v: Record<string, InputValue>, k: string) => String(v[k]);
const srcOf = (bars: Bar[], v: Record<string, InputValue>) => source(bars, str(v, "source") as Source);

const maStudy = (id: string, name: string, short: string, type: MaType | "HMA" | "VWMA", color: string, len: number): StudyDef => ({
  id,
  name,
  short,
  tags: "moving average ma",
  overlay: true,
  inputs: [n("length", "Length", len, 1, 1000), src()],
  plots: [line("ma", short, color, { width: 2 })],
  compute: (bars, v) => {
    const s = srcOf(bars, v);
    const len2 = num(v, "length");
    if (type === "HMA") return { ma: hma(s, len2) };
    if (type === "VWMA") return { ma: vwma(bars, s, len2) };
    return { ma: ma(type, s, len2) };
  },
});

export const STUDY_DEFS: StudyDef[] = [
  {
    id: "volume",
    name: "Volume",
    short: "Vol",
    overlay: true,
    inputs: [n("maLength", "MA Length", 20)],
    plots: [
      { key: "vol", label: "Volume", kind: "histogram", color: "rgba(34,197,94,0.35)", color2: "rgba(239,68,68,0.35)", colorBy: "candle" },
      line("ma", "Volume MA", "#2962ff", { hidden: true }),
    ],
    compute: (bars, v) => {
      const vol = bars.map((b) => b.volume);
      return { vol, ma: smaN(vol, num(v, "maLength")) };
    },
  },
  maStudy("sma", "Moving Average Simple", "SMA", "SMA", "#2962ff", 9),
  maStudy("ema", "Moving Average Exponential", "EMA", "EMA", "#f59e0b", 9),
  maStudy("wma", "Moving Average Weighted", "WMA", "WMA", "#e879f9", 9),
  maStudy("hma", "Hull Moving Average", "HMA", "HMA", "#22d3ee", 9),
  maStudy("vwma", "Volume Weighted Moving Average", "VWMA", "VWMA", "#a3e635", 20),
  {
    id: "bb",
    name: "Bollinger Bands",
    short: "BB",
    overlay: true,
    inputs: [n("length", "Length", 20), src(), f("mult", "StdDev", 2, 0.1, 10, 0.1)],
    plots: [line("basis", "Basis", "#ff6d00"), line("upper", "Upper", "#2962ff"), line("lower", "Lower", "#2962ff")],
    compute: (bars, v) => {
      const b = bollinger(srcOf(bars, v), num(v, "length"), num(v, "mult"));
      return { basis: b.mid, upper: b.upper, lower: b.lower };
    },
  },
  {
    id: "supertrend",
    name: "Supertrend",
    short: "Supertrend",
    overlay: true,
    inputs: [n("length", "ATR Length", 10), f("mult", "Factor", 3, 0.1, 20, 0.1)],
    plots: [line("up", "Up Trend", "#22c55e", { width: 2 }), line("down", "Down Trend", "#ef4444", { width: 2 })],
    compute: (bars, v) => {
      const st = supertrend(bars, num(v, "length"), num(v, "mult"));
      return {
        up: st.line.map((x, i) => (st.up[i] ? x : null)),
        down: st.line.map((x, i) => (st.up[i] === false ? x : null)),
      };
    },
  },
  {
    id: "vwap",
    name: "VWAP",
    short: "VWAP",
    tags: "volume weighted average price",
    overlay: true,
    intradayOnly: true,
    inputs: [],
    plots: [line("vwap", "VWAP", "#2dd4bf", { width: 2 })],
    compute: (bars) => ({ vwap: vwap(bars) }),
  },
  {
    id: "psar",
    name: "Parabolic SAR",
    short: "SAR",
    overlay: true,
    inputs: [f("start", "Start", 0.02, 0.001, 1, 0.001), f("inc", "Increment", 0.02, 0.001, 1, 0.001), f("max", "Max value", 0.2, 0.01, 1, 0.01)],
    plots: [{ key: "sar", label: "SAR", kind: "dots", color: "#2962ff" }],
    compute: (bars, v) => ({ sar: psar(bars, num(v, "start"), num(v, "inc"), num(v, "max")) }),
  },
  {
    id: "donchian",
    name: "Donchian Channels",
    short: "DC",
    overlay: true,
    inputs: [n("length", "Length", 20)],
    plots: [line("upper", "Upper", "#2962ff"), line("basis", "Basis", "#ff6d00"), line("lower", "Lower", "#2962ff")],
    compute: (bars, v) => {
      const len = num(v, "length");
      const up = highest(source(bars, "high"), len);
      const lo = lowest(source(bars, "low"), len);
      return { upper: up, lower: lo, basis: up.map((u, i) => (u === null || lo[i] === null ? null : (u + lo[i]!) / 2)) };
    },
  },
  {
    id: "keltner",
    name: "Keltner Channels",
    short: "KC",
    overlay: true,
    inputs: [n("length", "Length", 20), f("mult", "Multiplier", 2, 0.1, 10, 0.1), src(), n("atrLength", "ATR Length", 10)],
    plots: [line("upper", "Upper", "#2962ff"), line("basis", "Basis", "#2962ff"), line("lower", "Lower", "#2962ff")],
    compute: (bars, v) => {
      const basis = emaN(srcOf(bars, v), num(v, "length"));
      const r = atr(bars, num(v, "atrLength"));
      const m = num(v, "mult");
      const at = (sign: number) => basis.map((b, i) => (b === null || r[i] === null ? null : b + sign * m * r[i]!));
      return { basis, upper: at(1), lower: at(-1) };
    },
  },
  {
    id: "envelope",
    name: "Envelope",
    short: "Env",
    overlay: true,
    inputs: [n("length", "Length", 20), f("pct", "Percent", 10, 0.1, 100, 0.1), src()],
    plots: [line("upper", "Upper", "#2962ff"), line("basis", "Basis", "#ff6d00"), line("lower", "Lower", "#2962ff")],
    compute: (bars, v) => {
      const basis = smaN(srcOf(bars, v), num(v, "length"));
      const k = num(v, "pct") / 100;
      return { basis, upper: basis.map((b) => (b === null ? null : b * (1 + k))), lower: basis.map((b) => (b === null ? null : b * (1 - k))) };
    },
  },
  {
    id: "yearhl",
    name: "52 Week High/Low",
    short: "52W H/L",
    overlay: true,
    inputs: [],
    plots: [{ key: "hi", label: "High", kind: "step", color: "#22c55e" }, { key: "lo", label: "Low", kind: "step", color: "#ef4444" }],
    compute: (bars) => yearRange(bars),
  },
  {
    id: "rsi",
    name: "Relative Strength Index",
    short: "RSI",
    overlay: false,
    inputs: [n("length", "Length", 14), src(), { key: "maType", label: "Smoothing Line", type: "select", default: "SMA", options: ["None", ...MA_TYPES] }, n("maLength", "Smoothing Length", 14)],
    plots: [line("rsi", "RSI", "#7e57c2"), line("ma", "RSI-based MA", "#f7c548")],
    levels: [lvl("upper", "Upper Band", 70), lvl("middle", "Middle Band", 50), lvl("lower", "Lower Band", 30)],
    band: "rgba(126,87,194,0.1)",
    compute: (bars, v) => {
      const r = rsi(srcOf(bars, v), num(v, "length"));
      const t = str(v, "maType");
      return { rsi: r, ma: t === "None" ? r.map(() => null) : ma(t as MaType, r, num(v, "maLength")) };
    },
  },
  {
    id: "macd",
    name: "MACD",
    short: "MACD",
    tags: "moving average convergence divergence",
    overlay: false,
    inputs: [n("fast", "Fast Length", 12), n("slow", "Slow Length", 26), src(), n("signal", "Signal Smoothing", 9)],
    plots: [
      { key: "hist", label: "Histogram", kind: "histogram", color: "rgba(34,197,94,0.6)", color2: "rgba(239,68,68,0.6)", colorBy: "sign" },
      line("macd", "MACD", "#2962ff"),
      line("signal", "Signal", "#ff6d00"),
    ],
    levels: [lvl("zero", "Zero line", 0)],
    compute: (bars, v) => {
      const fast = num(v, "fast");
      const slow = num(v, "slow");
      if (fast >= slow) return { macd: [], signal: [], hist: [] };
      return macd(srcOf(bars, v), fast, slow, num(v, "signal"));
    },
  },
  {
    id: "stoch",
    name: "Stochastic",
    short: "Stoch",
    overlay: false,
    inputs: [n("k", "%K Length", 14), n("kSmooth", "%K Smoothing", 1), n("d", "%D Smoothing", 3)],
    plots: [line("k", "%K", "#2962ff"), line("d", "%D", "#ff6d00")],
    levels: [lvl("upper", "Upper Band", 80), lvl("middle", "Middle Band", 50), lvl("lower", "Lower Band", 20)],
    band: "rgba(33,150,243,0.1)",
    compute: (bars, v) => stochastic(bars, num(v, "k"), num(v, "kSmooth"), num(v, "d")),
  },
  {
    id: "stochrsi",
    name: "Stochastic RSI",
    short: "Stoch RSI",
    overlay: false,
    inputs: [n("k", "K", 3), n("d", "D", 3), n("rsi", "RSI Length", 14), n("stoch", "Stochastic Length", 14), src()],
    plots: [line("k", "K", "#2962ff"), line("d", "D", "#ff6d00")],
    levels: [lvl("upper", "Upper Band", 80), lvl("middle", "Middle Band", 50), lvl("lower", "Lower Band", 20)],
    band: "rgba(33,150,243,0.1)",
    compute: (bars, v) => stochRsi(srcOf(bars, v), num(v, "rsi"), num(v, "stoch"), num(v, "k"), num(v, "d")),
  },
  {
    id: "atr",
    name: "Average True Range",
    short: "ATR",
    overlay: false,
    inputs: [n("length", "Length", 14), maType("smoothing", "Smoothing", "RMA")],
    plots: [line("atr", "ATR", "#ef4444")],
    compute: (bars, v) => ({ atr: ma(str(v, "smoothing") as MaType, trueRange(bars), num(v, "length")) }),
  },
  {
    id: "adx",
    name: "Average Directional Index",
    short: "ADX",
    overlay: false,
    inputs: [n("adx", "ADX Smoothing", 14), n("di", "DI Length", 14)],
    plots: [line("adx", "ADX", "#ef4444")],
    compute: (bars, v) => ({ adx: dmi(bars, num(v, "di"), num(v, "adx")).adx }),
  },
  {
    id: "dmi",
    name: "Directional Movement Index",
    short: "DMI",
    overlay: false,
    inputs: [n("adx", "ADX Smoothing", 14), n("di", "DI Length", 14)],
    plots: [line("adx", "ADX", "#ef4444"), line("plus", "+DI", "#2962ff"), line("minus", "-DI", "#ff6d00")],
    compute: (bars, v) => dmi(bars, num(v, "di"), num(v, "adx")),
  },
  {
    id: "cci",
    name: "Commodity Channel Index",
    short: "CCI",
    overlay: false,
    inputs: [n("length", "Length", 20), src("hlc3")],
    plots: [line("cci", "CCI", "#2962ff")],
    levels: [lvl("upper", "Upper Band", 100), lvl("middle", "Middle Band", 0), lvl("lower", "Lower Band", -100)],
    band: "rgba(33,150,243,0.1)",
    compute: (bars, v) => ({ cci: cci(srcOf(bars, v), num(v, "length")) }),
  },
  {
    id: "willr",
    name: "Williams %R",
    short: "%R",
    overlay: false,
    inputs: [n("length", "Length", 14)],
    plots: [line("r", "%R", "#7e57c2")],
    levels: [lvl("upper", "Upper Band", -20), lvl("middle", "Middle Band", -50), lvl("lower", "Lower Band", -80)],
    band: "rgba(126,87,194,0.1)",
    compute: (bars, v) => ({ r: williamsR(bars, num(v, "length")) }),
  },
  {
    id: "mfi",
    name: "Money Flow Index",
    short: "MFI",
    overlay: false,
    inputs: [n("length", "Length", 14)],
    plots: [line("mfi", "MF", "#7e57c2")],
    levels: [lvl("upper", "Overbought", 80), lvl("middle", "Middle Band", 50), lvl("lower", "Oversold", 20)],
    band: "rgba(126,87,194,0.1)",
    compute: (bars, v) => ({ mfi: mfi(bars, num(v, "length")) }),
  },
  {
    id: "obv",
    name: "On Balance Volume",
    short: "OBV",
    overlay: false,
    inputs: [],
    plots: [line("obv", "OBV", "#2962ff")],
    compute: (bars) => ({ obv: obv(bars) }),
  },
  {
    id: "roc",
    name: "Rate Of Change",
    short: "ROC",
    overlay: false,
    inputs: [n("length", "Length", 9), src()],
    plots: [line("roc", "ROC", "#2962ff")],
    levels: [lvl("zero", "Zero Line", 0)],
    compute: (bars, v) => ({ roc: roc(srcOf(bars, v), num(v, "length")) }),
  },
  {
    id: "mom",
    name: "Momentum",
    short: "Mom",
    overlay: false,
    inputs: [n("length", "Length", 10), src()],
    plots: [line("mom", "Mom", "#2962ff")],
    compute: (bars, v) => ({ mom: momentum(srcOf(bars, v), num(v, "length")) }),
  },
  {
    id: "aroon",
    name: "Aroon",
    short: "Aroon",
    overlay: false,
    inputs: [n("length", "Length", 14)],
    plots: [line("up", "Aroon Up", "#ff6d00"), line("down", "Aroon Down", "#2962ff")],
    compute: (bars, v) => aroon(bars, num(v, "length")),
  },
  {
    id: "cmf",
    name: "Chaikin Money Flow",
    short: "CMF",
    overlay: false,
    inputs: [n("length", "Length", 20)],
    plots: [line("cmf", "CMF", "#43a047")],
    levels: [lvl("zero", "Zero", 0)],
    compute: (bars, v) => ({ cmf: cmf(bars, num(v, "length")) }),
  },
  {
    id: "ad",
    name: "Accumulation/Distribution",
    short: "Accum/Dist",
    overlay: false,
    inputs: [],
    plots: [line("ad", "Accumulation/Distribution", "#999915")],
    compute: (bars) => ({ ad: accDist(bars) }),
  },
  {
    id: "ao",
    name: "Awesome Oscillator",
    short: "AO",
    overlay: false,
    inputs: [],
    plots: [{ key: "ao", label: "AO", kind: "histogram", color: "#22c55e", color2: "#ef4444", colorBy: "rising" }],
    compute: (bars) => ({ ao: awesome(bars) }),
  },
  {
    id: "bbpct",
    name: "Bollinger Bands %B",
    short: "BB %B",
    overlay: false,
    inputs: [n("length", "Length", 20), src(), f("mult", "StdDev", 2, 0.1, 10, 0.1)],
    plots: [line("b", "Bollinger Bands %B", "#26a69a")],
    levels: [lvl("upper", "Overbought", 1), lvl("lower", "Oversold", 0)],
    band: "rgba(38,166,154,0.1)",
    compute: (bars, v) => {
      const s = srcOf(bars, v);
      const b = bollinger(s, num(v, "length"), num(v, "mult"));
      return {
        b: s.map((x, i) => {
          const u = b.upper[i];
          const l = b.lower[i];
          return u === null || l === null || u === l ? null : (x - l) / (u - l);
        }),
      };
    },
  },
  {
    id: "bbw",
    name: "Bollinger BandWidth",
    short: "BBW",
    overlay: false,
    inputs: [n("length", "Length", 20), src(), f("mult", "StdDev", 2, 0.1, 10, 0.1)],
    plots: [line("bbw", "Bollinger BandWidth", "#2962ff")],
    compute: (bars, v) => {
      const b = bollinger(srcOf(bars, v), num(v, "length"), num(v, "mult"));
      return {
        bbw: b.mid.map((m, i) => (m === null || !m || b.upper[i] === null ? null : ((b.upper[i]! - b.lower[i]!) / m) * 100)),
      };
    },
  },
  {
    id: "macross",
    name: "Moving Average Cross",
    short: "MA Cross",
    tags: "ema sma crossover golden cross",
    overlay: true,
    inputs: [n("fast", "Short", 9), n("slow", "Long", 21), maType("type", "Type", "EMA")],
    plots: [line("fast", "Short", "#f59e0b", { width: 2 }), line("slow", "Long", "#2962ff", { width: 2 })],
    compute: (bars, v) => {
      const s = source(bars, "close");
      const t = str(v, "type") as MaType;
      return { fast: ma(t, s, num(v, "fast")), slow: ma(t, s, num(v, "slow")) };
    },
  },
];

// Keep the dialog list alphabetical like TradingView.
STUDY_DEFS.sort((a, b) => a.name.localeCompare(b.name));

export const defById = (id: string) => STUDY_DEFS.find((d) => d.id === id);

export const ALL_TIMEFRAMES: Timeframes = { minutes: true, hours: true, days: true, weeks: true, months: true };

/** A fresh instance with defaults (or the user's saved defaults for this indicator). */
export function newInstance(def: StudyDef, saved?: Partial<StudyInstance>, uid = crypto.randomUUID()): StudyInstance {
  const base: StudyInstance = {
    uid,
    def: def.id,
    inputs: Object.fromEntries(def.inputs.map((i) => [i.key, i.default])),
    plots: Object.fromEntries(
      def.plots.map((p) => [p.key, { visible: !p.hidden, color: p.color, color2: p.color2, width: p.width ?? 1, line: "solid" as const }]),
    ),
    levels: Object.fromEntries((def.levels ?? []).map((l) => [l.key, { visible: true, value: l.value, color: l.color, width: 1, line: "dashed" as const }])),
    band: def.band ? { visible: true, color: def.band } : null,
    hidden: false,
    show: def.intradayOnly ? { ...ALL_TIMEFRAMES, days: false, weeks: false, months: false } : { ...ALL_TIMEFRAMES },
  };
  return saved ? sanitize({ ...base, ...saved, uid, def: def.id }) ?? base : base;
}

const isColor = (c: unknown): c is string => typeof c === "string" && /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,]+\))$/i.test(c);

/** Clamp anything read from storage to valid values; null if the indicator no longer exists. */
export function sanitize(raw: unknown): StudyInstance | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Partial<StudyInstance>;
  const def = typeof r.def === "string" ? defById(r.def) : undefined;
  if (!def) return null;
  const fresh = newInstance(def, undefined, typeof r.uid === "string" ? r.uid : crypto.randomUUID());
  for (const i of def.inputs) {
    const v = r.inputs?.[i.key];
    if (i.type === "int" || i.type === "float") {
      const x = Number(v);
      if (Number.isFinite(x)) {
        const c = Math.min(i.max, Math.max(i.min, x));
        fresh.inputs[i.key] = i.type === "int" ? Math.round(c) : c;
      }
    } else if (i.type === "source") {
      if (SOURCES.includes(v as Source)) fresh.inputs[i.key] = v as Source;
    } else if (i.type === "select" && i.options.includes(String(v))) fresh.inputs[i.key] = String(v);
  }
  for (const p of def.plots) {
    const s = r.plots?.[p.key];
    if (!s) continue;
    const cur = fresh.plots[p.key];
    fresh.plots[p.key] = {
      visible: typeof s.visible === "boolean" ? s.visible : cur.visible,
      color: isColor(s.color) ? s.color : cur.color,
      color2: isColor(s.color2) ? s.color2 : cur.color2,
      width: [1, 2, 3, 4].includes(s.width) ? s.width : cur.width,
      line: ["solid", "dashed", "dotted"].includes(s.line) ? s.line : "solid",
    };
  }
  for (const l of def.levels ?? []) {
    const s = r.levels?.[l.key];
    if (!s) continue;
    fresh.levels[l.key] = {
      visible: typeof s.visible === "boolean" ? s.visible : true,
      value: Number.isFinite(Number(s.value)) ? Number(s.value) : l.value,
      color: isColor(s.color) ? s.color : l.color,
      width: [1, 2, 3, 4].includes(s.width) ? s.width : 1,
      line: ["solid", "dashed", "dotted"].includes(s.line) ? s.line : "dashed",
    };
  }
  if (fresh.band && r.band) {
    fresh.band = { visible: r.band.visible !== false, color: isColor(r.band.color) ? r.band.color : fresh.band.color };
  }
  fresh.hidden = r.hidden === true;
  if (r.show && typeof r.show === "object") {
    for (const k of Object.keys(ALL_TIMEFRAMES) as (keyof Timeframes)[]) {
      if (typeof r.show[k] === "boolean") fresh.show[k] = r.show[k];
    }
  }
  return fresh;
}

/** Legend title: short name + inputs, like "RSI 14 close SMA 14". */
export function studyTitle(inst: StudyInstance): string {
  const def = defById(inst.def);
  if (!def) return "";
  // Like TradingView: hide the default "close" source and an unused smoothing line.
  const parts = def.inputs
    .filter((i) => !(i.type === "source" && inst.inputs[i.key] === "close"))
    .filter((i) => !(def.id === "rsi" && i.key === "maLength" && inst.inputs.maType === "None"))
    .filter(() => !(def.id === "volume" && !inst.plots.ma?.visible))
    .map((i) => inst.inputs[i.key]);
  return [def.short, ...parts].join(" ");
}

export type IntervalGroup = keyof Timeframes;
export function intervalGroup(interval: string): IntervalGroup {
  if (interval.endsWith("m") && interval !== "1mo") return "minutes";
  if (interval.endsWith("h")) return "hours";
  if (interval === "1w") return "weeks";
  if (interval === "1mo") return "months";
  return "days";
}

/** Search like TradingView: substring of name/short/tags, or the initials ("rsi" → Relative Strength Index). */
export function matchStudy(def: StudyDef, query: string): number[] | null {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const name = def.name.toLowerCase();
  const at = name.indexOf(q);
  if (at >= 0) return Array.from({ length: q.length }, (_, i) => at + i);
  // Initials of each word.
  const starts: number[] = [];
  for (let i = 0; i < name.length; i++) if (/[a-z0-9%]/.test(name[i]) && (i === 0 || /[\s/(-]/.test(name[i - 1]))) starts.push(i);
  if (q.length <= starts.length) {
    for (let s = 0; s + q.length <= starts.length; s++) {
      const pick = starts.slice(s, s + q.length);
      if (pick.every((p, j) => name[p] === q[j])) return pick;
    }
  }
  if (def.short.toLowerCase().includes(q) || (def.tags ?? "").includes(q)) return [];
  return null;
}

export function searchStudies(query: string): { def: StudyDef; hits: number[] }[] {
  const out: { def: StudyDef; hits: number[]; rank: number }[] = [];
  for (const def of STUDY_DEFS) {
    const hits = matchStudy(def, query);
    if (hits === null) continue;
    const rank = !query.trim() ? 0 : hits.length && hits[0] === 0 ? 0 : hits.length ? 1 : 2;
    out.push({ def, hits, rank });
  }
  return out.sort((a, b) => a.rank - b.rank || a.def.name.localeCompare(b.def.name));
}

/** Default layout: Volume only (like a fresh TradingView chart). */
export function defaultStudies(): StudyInstance[] {
  const vol = defById("volume");
  return vol ? [newInstance(vol, undefined, "default-volume")] : [];
}
