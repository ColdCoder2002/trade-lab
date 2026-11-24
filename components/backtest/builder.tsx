"use client";

import { useState } from "react";

import { draftProblem, draftToStrategy, OP_LABEL, type Draft, type Group } from "@/lib/backtest/rules";
import type { Compare, IndicatorSpec, Op, Operand, PriceField, Source, Strategy, Timeframe } from "@/lib/backtest/types";
import { Segmented, Select, TextInput } from "@/components/backtest/fields";
import { Sheet } from "@/components/backtest/sheet";

const FIELDS: { value: PriceField; label: string }[] = [
  { value: "close", label: "Close" },
  { value: "open", label: "Open" },
  { value: "high", label: "High" },
  { value: "low", label: "Low" },
  { value: "volume", label: "Volume" },
  { value: "hlc3", label: "Typical price" },
  { value: "time", label: "Time (HHMM, intraday)" },
];
const SOURCES = FIELDS.filter((f) => f.value !== "time") as { value: Source; label: string }[];
const OPS = (Object.keys(OP_LABEL) as Op[]).map((o) => ({ value: o, label: OP_LABEL[o] }));
const TIMEFRAMES: Timeframe[] = ["1D", "1W", "1h", "15m"];

function indicatorOperand(spec: IndicatorSpec): Operand {
  return {
    kind: "ind",
    name: spec.name,
    params: Object.fromEntries(spec.params.map((p) => [p.name, p.default])),
    output: spec.outputs[0],
    source: "close",
  };
}

function OperandField({ value, onChange, specs, label }: { value: Operand; onChange: (o: Operand) => void; specs: IndicatorSpec[]; label: string }) {
  const [more, setMore] = useState(false);
  const spec = value.kind === "ind" ? specs.find((s) => s.name === value.name) : undefined;
  const kinds = [
    { value: "ind" as const, label: "Indicator" },
    { value: "price" as const, label: "Price" },
    { value: "value" as const, label: "Number" },
  ];
  function setKind(kind: Operand["kind"]) {
    if (kind === value.kind) return;
    if (kind === "price") onChange({ kind: "price", field: "close" });
    else if (kind === "value") onChange({ kind: "value", value: 0 });
    else onChange(indicatorOperand(specs.find((s) => s.name === "ema") ?? specs[0]));
  }
  const num = (v: string) => (v === "" ? 0 : Number(v));

  return (
    <div className="min-w-0 flex-1 space-y-1.5 rounded-lg border border-zinc-800 p-2">
      <Select label={`${label} type`} value={value.kind} options={kinds} onChange={setKind} />
      {value.kind === "value" && (
        <TextInput type="number" step="any" aria-label={`${label} number`} value={value.value} onChange={(e) => onChange({ ...value, value: num(e.target.value) })} />
      )}
      {value.kind === "price" && (
        <Select label={`${label} price`} value={value.field} options={FIELDS} onChange={(field) => onChange({ ...value, field })} />
      )}
      {value.kind === "ind" && (
        <>
          <Select
            label={`${label} indicator`}
            value={value.name}
            options={specs.map((s) => ({ value: s.name, label: s.label + (s.intraday_only ? " (intraday)" : "") }))}
            onChange={(name) => onChange(indicatorOperand(specs.find((s) => s.name === name)!))}
          />
          {spec && spec.params.length > 0 && (
            <div className="grid grid-cols-2 gap-1">
              {spec.params.map((p) => (
                <label key={p.name} className="text-[10px] text-zinc-500">
                  {p.name.replace(/_/g, " ")}
                  <TextInput
                    type="number"
                    step={p.integer ? "1" : "any"}
                    min={p.lo}
                    max={p.hi}
                    aria-label={`${label} ${p.name}`}
                    value={value.params[p.name] ?? p.default}
                    onChange={(e) => onChange({ ...value, params: { ...value.params, [p.name]: num(e.target.value) } })}
                  />
                </label>
              ))}
            </div>
          )}
          {spec && spec.outputs.length > 1 && (
            <Select
              label={`${label} output`}
              value={value.output ?? spec.outputs[0]}
              options={spec.outputs.map((o) => ({ value: o, label: o.replace(/_/g, " ") }))}
              onChange={(output) => onChange({ ...value, output })}
            />
          )}
          {spec?.uses_source && (
            <Select label={`${label} source`} value={value.source ?? "close"} options={SOURCES} onChange={(source) => onChange({ ...value, source })} />
          )}
        </>
      )}
      {value.kind !== "value" && (
        <>
          <button type="button" onClick={() => setMore(!more)} className="text-[10px] text-sky-400 hover:underline">
            {more ? "less" : "bars ago / multiply"}
          </button>
          {more && (
            <div className="grid grid-cols-2 gap-1">
              <label className="text-[10px] text-zinc-500">
                bars ago
                <TextInput type="number" min={0} step="1" aria-label={`${label} bars ago`} value={value.shift ?? 0} onChange={(e) => onChange({ ...value, shift: num(e.target.value) })} />
              </label>
              <label className="text-[10px] text-zinc-500">
                × factor
                <TextInput type="number" min={0} step="any" aria-label={`${label} factor`} value={value.factor ?? 1} onChange={(e) => onChange({ ...value, factor: num(e.target.value) || 1 })} />
              </label>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function GroupEditor({ title, group, onChange, specs }: { title: string; group: Group; onChange: (g: Group) => void; specs: IndicatorSpec[] }) {
  const set = (i: number, c: Compare) => onChange({ ...group, conds: group.conds.map((x, j) => (j === i ? c : x)) });
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{title}</h3>
        {group.conds.length > 1 && (
          <Segmented
            label={`${title} join`}
            value={group.join}
            onChange={(join) => onChange({ ...group, join })}
            options={[
              { value: "all", label: "ALL must be true" },
              { value: "any", label: "ANY is enough" },
            ]}
          />
        )}
      </div>
      {group.conds.map((c, i) => (
        <div key={i} className="rounded-xl border border-zinc-800 bg-zinc-900/30 p-2">
          <div className="flex flex-col gap-2 md:flex-row md:items-start">
            <OperandField label={`${title} ${i + 1} left`} value={c.left} specs={specs} onChange={(left) => set(i, { ...c, left })} />
            <div className="md:w-36">
              <Select label={`${title} ${i + 1} condition`} value={c.op} options={OPS} onChange={(op) => set(i, { ...c, op })} />
            </div>
            <OperandField label={`${title} ${i + 1} right`} value={c.right} specs={specs} onChange={(right) => set(i, { ...c, right })} />
          </div>
          {group.conds.length > 1 && (
            <button
              type="button"
              onClick={() => onChange({ ...group, conds: group.conds.filter((_, j) => j !== i) })}
              className="mt-1 text-[11px] text-red-400 hover:underline"
            >
              Remove condition
            </button>
          )}
        </div>
      ))}
      {group.conds.length < 10 && (
        <button
          type="button"
          onClick={() => onChange({ ...group, conds: [...group.conds, { ...group.conds[group.conds.length - 1] }] })}
          className="rounded-lg border border-dashed border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:border-emerald-500"
        >
          + Add condition
        </button>
      )}
    </section>
  );
}

export function Builder({
  initial,
  specs,
  onSave,
  onClose,
}: {
  initial: Draft;
  specs: IndicatorSpec[];
  onSave: (s: Strategy) => void;
  onClose: () => void;
}) {
  const [d, setD] = useState<Draft>(initial);
  const problem = draftProblem(d);
  const toggleTf = (t: Timeframe) =>
    setD({ ...d, timeframes: d.timeframes.includes(t) ? d.timeframes.filter((x) => x !== t) : [...d.timeframes, t] });

  return (
    <Sheet
      wide
      title={initial.id ? "Edit custom strategy" : "New custom strategy"}
      onClose={onClose}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-amber-400">{problem}</p>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="rounded-lg border border-zinc-700 px-4 py-2 text-sm hover:bg-zinc-900">
              Cancel
            </button>
            <button
              type="button"
              disabled={!!problem}
              onClick={() => onSave(draftToStrategy(d))}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium on-accent hover:bg-emerald-500 disabled:opacity-50"
            >
              Save & use
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-5">
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="text-xs text-zinc-400">
            Name
            <TextInput aria-label="Strategy name" value={d.name} maxLength={80} onChange={(e) => setD({ ...d, name: e.target.value })} />
          </label>
          <label className="text-xs text-zinc-400">
            Note (optional)
            <TextInput aria-label="Strategy note" value={d.description} maxLength={500} onChange={(e) => setD({ ...d, description: e.target.value })} />
          </label>
        </div>
        <div className="flex flex-wrap gap-4">
          <div className="text-xs text-zinc-400">
            Direction
            <Segmented
              label="Direction"
              value={d.side}
              onChange={(side) => setD({ ...d, side, timeframes: side === "short" ? d.timeframes.filter((t) => t === "1h" || t === "15m") : d.timeframes })}
              options={[
                { value: "long", label: "Buy (long)" },
                { value: "short", label: "Sell first (short, intraday)" },
              ]}
            />
          </div>
          <div className="text-xs text-zinc-400">
            Timeframes
            <div className="flex gap-1">
              {TIMEFRAMES.map((t) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={d.timeframes.includes(t)}
                  disabled={d.side === "short" && (t === "1D" || t === "1W")}
                  onClick={() => toggleTf(t)}
                  className={`rounded-md px-2.5 py-1 text-xs disabled:opacity-30 ${d.timeframes.includes(t) ? "bg-emerald-600 on-accent" : "bg-zinc-900 text-zinc-300"}`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>
        </div>
        <GroupEditor title={d.side === "short" ? "Short when" : "Buy when"} group={d.entry} specs={specs} onChange={(entry) => setD({ ...d, entry })} />
        <GroupEditor title={d.side === "short" ? "Cover when" : "Sell when"} group={d.exit} specs={specs} onChange={(exit) => setD({ ...d, exit })} />
        <p className="text-[11px] text-zinc-500">
          Stop-loss, target and trailing stop are set on the main form. Custom strategies are saved in this browser for now.
        </p>
      </div>
    </Sheet>
  );
}
