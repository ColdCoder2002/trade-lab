/** Strategy rules as readable text, and the flat condition model used by the builder. */

import type { Category, Compare, IndicatorSpec, Op, Operand, Rule, Side, Strategy, Timeframe } from "@/lib/backtest/types";

export const OP_LABEL: Record<Op, string> = {
  gt: ">",
  gte: "≥",
  lt: "<",
  lte: "≤",
  crosses_above: "crosses above",
  crosses_below: "crosses below",
};

const FIELD_LABEL: Record<string, string> = {
  open: "Open",
  high: "High",
  low: "Low",
  close: "Close",
  volume: "Volume",
  hl2: "(High+Low)/2",
  hlc3: "Typical price",
  ohlc4: "OHLC average",
  time: "Time",
};

export type Labels = Record<string, string>;

export function labelsOf(specs: IndicatorSpec[]): Labels {
  return Object.fromEntries(specs.map((s) => [s.name, s.label]));
}

const hhmm = (v: number) => `${String(Math.floor(v / 100)).padStart(2, "0")}:${String(v % 100).padStart(2, "0")}`;

function wrap(text: string, shift?: number, factor?: number): string {
  let out = text;
  if (shift) out += ` (${shift} bar${shift > 1 ? "s" : ""} ago)`;
  if (factor && factor !== 1) out = `${factor} × ${out}`;
  return out;
}

export function describeOperand(o: Operand, labels: Labels = {}, timeContext = false): string {
  if (o.kind === "value") return timeContext ? hhmm(o.value) : String(o.value);
  if (o.kind === "price") return wrap(FIELD_LABEL[o.field] ?? o.field, o.shift, o.factor);
  const name = labels[o.name] ?? o.name.toUpperCase();
  const params = Object.values(o.params ?? {});
  let text = params.length ? `${name}(${params.join(", ")})` : name;
  const single = !o.output || o.output === "value";
  if (!single) text += ` ${o.output!.replace(/_/g, " ")}`;
  if (o.source && o.source !== "close") text += ` of ${FIELD_LABEL[o.source].toLowerCase()}`;
  return wrap(text, o.shift, o.factor);
}

export function describeCompare(c: Compare, labels: Labels = {}): string {
  const time = (c.left.kind === "price" && c.left.field === "time") || (c.right.kind === "price" && c.right.field === "time");
  return `${describeOperand(c.left, labels, time)} ${OP_LABEL[c.op]} ${describeOperand(c.right, labels, time)}`;
}

export function describeRule(r: Rule, labels: Labels = {}, nested = false): string {
  if ("op" in r) return describeCompare(r, labels);
  if ("not" in r) return `NOT (${describeRule(r.not, labels, true)})`;
  const parts = "all" in r ? r.all : r.any;
  const text = parts.map((p) => describeRule(p, labels, true)).join("all" in r ? " AND " : " OR ");
  return nested && parts.length > 1 ? `(${text})` : text;
}

// ---- builder model: one group of conditions joined by AND or OR ----

export type Group = { join: "all" | "any"; conds: Compare[] };

export type Draft = {
  id: string;
  name: string;
  description: string;
  side: Side;
  timeframes: Timeframe[];
  entry: Group;
  exit: Group;
};

/** A rule as one flat group, or null when it nests AND inside OR (not editable in the builder). */
export function toGroup(r: Rule): Group | null {
  if ("op" in r) return { join: "all", conds: [r] };
  if ("not" in r) return null;
  const join = "all" in r ? "all" : "any";
  const conds: Compare[] = [];
  for (const part of "all" in r ? r.all : r.any) {
    if ("op" in part) conds.push(part);
    else {
      const inner = toGroup(part);
      if (!inner || (inner.join !== join && inner.conds.length > 1)) return null;
      conds.push(...inner.conds);
    }
  }
  return { join, conds };
}

export function fromGroup(g: Group): Rule {
  return g.conds.length === 1 ? g.conds[0] : g.join === "all" ? { all: g.conds } : { any: g.conds };
}

export function slug(text: string): string {
  const s = text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50);
  return s.length >= 3 ? s : `custom-${s || "strategy"}`;
}

const CUSTOM: Category = "custom";

export function draftToStrategy(d: Draft): Strategy {
  return {
    id: d.id || slug(d.name),
    name: d.name.trim() || "My strategy",
    description: d.description.trim(),
    category: CUSTOM,
    side: d.side,
    timeframes: d.timeframes,
    entry: fromGroup(d.entry),
    exit: fromGroup(d.exit),
    stop_loss: null,
    target: null,
    trailing: null,
    breakeven: null,
  };
}

/** Start the builder from a strategy (a built-in to customise, or a saved custom one). */
export function strategyToDraft(s: Strategy, copy: boolean): Draft | null {
  const entry = toGroup(s.entry);
  const exit = toGroup(s.exit);
  if (!entry || !exit) return null;
  return {
    id: copy ? slug(`my-${s.id}`) : s.id,
    name: copy ? `My ${s.name}` : s.name,
    description: s.description,
    side: s.side,
    timeframes: [...s.timeframes],
    entry,
    exit,
  };
}

export function emptyDraft(): Draft {
  const close: Operand = { kind: "price", field: "close" };
  const ema: Operand = { kind: "ind", name: "ema", params: { period: 20 }, output: "value", source: "close" };
  return {
    id: "",
    name: "My strategy",
    description: "",
    side: "long",
    timeframes: ["1D"],
    entry: { join: "all", conds: [{ op: "crosses_above", left: close, right: ema }] },
    exit: { join: "all", conds: [{ op: "crosses_below", left: close, right: ema }] },
  };
}

/** First builder problem the user can fix before sending, or null. */
export function draftProblem(d: Draft): string | null {
  if (!d.name.trim()) return "Give the strategy a name.";
  if (!d.timeframes.length) return "Pick at least one timeframe.";
  if (!d.entry.conds.length || !d.exit.conds.length) return "Add at least one buy and one sell condition.";
  if (d.side === "short" && d.timeframes.some((t) => t === "1D" || t === "1W")) return "Short strategies work on 1h / 15m only.";
  for (const c of [...d.entry.conds, ...d.exit.conds]) {
    if (c.left.kind === "value" && c.right.kind === "value") return "Each condition needs a price or an indicator.";
  }
  return null;
}
