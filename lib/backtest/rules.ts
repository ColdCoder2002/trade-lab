/** Strategy rules as readable text. */

import type { Compare, IndicatorSpec, Op, Operand, Rule } from "@/lib/backtest/types";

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
  if ("pattern" in r) {
    const name = r.pattern
      .split("_")
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" ");
    return r.within && r.within > 1 ? `${name} candle in the last ${r.within} candles` : `${name} candle`;
  }
  const parts = "all" in r ? r.all : r.any;
  const text = parts.map((p) => describeRule(p, labels, true)).join("all" in r ? " AND " : " OR ");
  return nested && parts.length > 1 ? `(${text})` : text;
}
