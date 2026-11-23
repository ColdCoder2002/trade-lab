"use client";

import { motion } from "motion/react";
import { useRef, useState } from "react";

import {
  SOURCE_OPTIONS,
  type InputDef,
  type PlotStyle,
  type StudyDef,
  type StudyInstance,
  type Timeframes,
} from "@/lib/indicators/studies";
import { ColorPicker } from "@/components/common/color-picker";

const field = "h-9 rounded-md border border-zinc-700 bg-transparent px-2 text-sm outline-none focus:border-sky-500";

function InputRow({ def, value, onChange }: { def: InputDef; value: number | string; onChange: (v: number | string) => void }) {
  const id = `in-${def.key}`;
  let control: React.ReactNode;
  if (def.type === "int" || def.type === "float") {
    control = (
      <input
        id={id}
        type="number"
        inputMode="decimal"
        min={def.min}
        max={def.max}
        step={def.step ?? 1}
        value={value}
        onChange={(e) => onChange(e.target.value === "" ? "" : Number(e.target.value))}
        onBlur={() => {
          const x = Number(value);
          const c = Number.isFinite(x) ? Math.min(def.max, Math.max(def.min, x)) : def.default;
          onChange(def.type === "int" ? Math.round(c) : c);
        }}
        className={`${field} w-28 tabular-nums`}
      />
    );
  } else {
    const opts: readonly string[] = def.type === "select" ? def.options : SOURCE_OPTIONS;
    control = (
      <select id={id} value={String(value)} onChange={(e) => onChange(e.target.value)} className={`${field} w-28 bg-zinc-950`}>
        {opts.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    );
  }
  return (
    <div className="flex items-center justify-between gap-4 py-2">
      <label htmlFor={id} className="text-sm">
        {def.label}
      </label>
      {control}
    </div>
  );
}

const TF_LABELS: [keyof Timeframes, string][] = [
  ["minutes", "Minutes (15m)"],
  ["hours", "Hours (1h, 2h, 4h)"],
  ["days", "Days (1D)"],
  ["weeks", "Weeks (1W)"],
  ["months", "Months (1M)"],
];

type Tab = "inputs" | "style" | "visibility";

/** Settings dialog for one indicator. Changes preview live; Cancel restores. */
export function StudySettings({
  def,
  inst,
  onPreview,
  onClose,
  onSaveDefault,
  onReset,
}: {
  def: StudyDef;
  inst: StudyInstance;
  onPreview: (s: StudyInstance) => void;
  onClose: () => void;
  onSaveDefault: (s: StudyInstance) => void;
  onReset: () => StudyInstance;
}) {
  const original = useRef(inst);
  const [draft, setDraft] = useState(inst);
  const [tab, setTab] = useState<Tab>(def.inputs.length ? "inputs" : "style");
  const [menu, setMenu] = useState(false);

  const update = (next: StudyInstance) => {
    setDraft(next);
    // Preview only with complete numbers (an empty box while typing is skipped).
    if (Object.values(next.inputs).every((v) => v !== "")) onPreview(next);
  };
  const setPlot = (key: string, p: Partial<PlotStyle>) => update({ ...draft, plots: { ...draft.plots, [key]: { ...draft.plots[key], ...p } } });

  function cancel() {
    onPreview(original.current);
    onClose();
  }
  function ok() {
    const fixed = { ...draft, inputs: { ...draft.inputs } };
    for (const i of def.inputs) if (fixed.inputs[i.key] === "") fixed.inputs[i.key] = i.default;
    onPreview(fixed);
    onClose();
  }

  const tabs: [Tab, string][] = [
    ["inputs", "Inputs"],
    ["style", "Style"],
    ["visibility", "Visibility"],
  ];

  return (
    <div className="absolute inset-0 z-[90] flex items-center justify-center bg-black/30 p-4" onMouseDown={cancel}>
      <motion.div
        role="dialog"
        aria-label={`${def.short} settings`}
        initial={{ opacity: 0, scale: 0.97 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.15 }}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            cancel();
          }
        }}
        className="flex max-h-[85vh] w-full max-w-md flex-col rounded-xl border border-zinc-800 bg-zinc-950 shadow-2xl"
      >
        <div className="flex items-center justify-between px-6 pt-5">
          <h2 className="text-lg font-semibold">{def.short}</h2>
          <button onClick={cancel} aria-label="Close settings" className="grid h-8 w-8 place-items-center rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-white">
            ✕
          </button>
        </div>
        <div className="mt-3 flex gap-6 border-b border-zinc-800 px-6" role="tablist">
          {tabs.map(([id, label]) => (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`relative pb-2 text-[15px] font-medium ${tab === id ? "text-white" : "text-zinc-500 hover:text-zinc-200"}`}
            >
              {label}
              {tab === id && <motion.span layoutId="study-tab" className="absolute inset-x-0 -bottom-px h-0.5 rounded bg-zinc-100" />}
            </button>
          ))}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-3">
          {tab === "inputs" &&
            (def.inputs.length ? (
              def.inputs.map((i) => (
                <InputRow key={i.key} def={i} value={draft.inputs[i.key]} onChange={(v) => update({ ...draft, inputs: { ...draft.inputs, [i.key]: v } })} />
              ))
            ) : (
              <p className="py-4 text-sm text-zinc-500">This indicator has no inputs.</p>
            ))}

          {tab === "style" && (
            <div className="space-y-1">
              {def.plots.map((p) => {
                const s = draft.plots[p.key];
                return (
                  <div key={p.key} className="flex items-center gap-2 py-1.5">
                    <label className="flex min-w-0 flex-1 items-center gap-2 text-sm">
                      <input type="checkbox" checked={s.visible} onChange={(e) => setPlot(p.key, { visible: e.target.checked })} className="h-4 w-4 accent-sky-500" />
                      <span className="truncate">{p.label}</span>
                    </label>
                    {p.kind === "histogram" ? (
                      <>
                        <ColorPicker label={p.label} value={s.color} onChange={(c) => setPlot(p.key, { color: c })} />
                        {s.color2 && <ColorPicker label={`${p.label} falling`} value={s.color2} onChange={(c) => setPlot(p.key, { color2: c })} />}
                      </>
                    ) : (
                      <ColorPicker
                        label={p.label}
                        value={s.color}
                        onChange={(c) => setPlot(p.key, { color: c })}
                        width={s.width}
                        onWidth={(w) => setPlot(p.key, { width: w })}
                        line={p.kind === "dots" ? undefined : s.line}
                        onLine={p.kind === "dots" ? undefined : (l) => setPlot(p.key, { line: l })}
                      />
                    )}
                  </div>
                );
              })}
              {(def.levels ?? []).map((l) => {
                const s = draft.levels[l.key];
                return (
                  <div key={l.key} className="flex items-center gap-2 py-1.5">
                    <label className="flex min-w-0 flex-1 items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={s.visible}
                        onChange={(e) => update({ ...draft, levels: { ...draft.levels, [l.key]: { ...s, visible: e.target.checked } } })}
                        className="h-4 w-4 accent-sky-500"
                      />
                      <span className="truncate">{l.label}</span>
                    </label>
                    <ColorPicker
                      label={l.label}
                      value={s.color}
                      onChange={(c) => update({ ...draft, levels: { ...draft.levels, [l.key]: { ...s, color: c } } })}
                      width={s.width}
                      onWidth={(w) => update({ ...draft, levels: { ...draft.levels, [l.key]: { ...s, width: w } } })}
                      line={s.line}
                      onLine={(ln) => update({ ...draft, levels: { ...draft.levels, [l.key]: { ...s, line: ln } } })}
                    />
                    <input
                      type="number"
                      aria-label={`${l.label} value`}
                      value={s.value}
                      step="any"
                      onChange={(e) => update({ ...draft, levels: { ...draft.levels, [l.key]: { ...s, value: Number(e.target.value) } } })}
                      className={`${field} w-24 tabular-nums`}
                    />
                  </div>
                );
              })}
              {draft.band && (
                <div className="flex items-center gap-2 py-1.5">
                  <label className="flex flex-1 items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={draft.band.visible}
                      onChange={(e) => update({ ...draft, band: { ...draft.band!, visible: e.target.checked } })}
                      className="h-4 w-4 accent-sky-500"
                    />
                    Background
                  </label>
                  <ColorPicker label="Background" value={draft.band.color} onChange={(c) => update({ ...draft, band: { ...draft.band!, color: c } })} />
                </div>
              )}
            </div>
          )}

          {tab === "visibility" && (
            <div className="space-y-1 py-1">
              <p className="pb-2 text-xs text-zinc-500">Show this indicator on these candle sizes.</p>
              {TF_LABELS.map(([k, label]) => (
                <label key={k} className="flex items-center gap-3 py-1.5 text-sm">
                  <input
                    type="checkbox"
                    checked={draft.show[k]}
                    onChange={(e) => update({ ...draft, show: { ...draft.show, [k]: e.target.checked } })}
                    className="h-4 w-4 accent-sky-500"
                  />
                  {label}
                </label>
              ))}
              {def.intradayOnly && <p className="pt-2 text-xs text-zinc-500">{def.short} resets each day, so it is meant for intraday candles.</p>}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 border-t border-zinc-800 px-6 py-4">
          <div className="relative">
            <button onClick={() => setMenu((m) => !m)} aria-expanded={menu} className="h-9 rounded-md border border-zinc-700 px-3 text-sm hover:bg-zinc-900">
              Defaults ▾
            </button>
            {menu && (
              <div className="absolute bottom-11 left-0 z-10 w-48 rounded-lg border border-zinc-800 bg-zinc-950 py-1 shadow-xl">
                <button
                  onClick={() => {
                    update({ ...onReset(), uid: draft.uid, hidden: draft.hidden });
                    setMenu(false);
                  }}
                  className="block w-full px-3 py-2 text-left text-sm hover:bg-zinc-900"
                >
                  Reset settings
                </button>
                <button
                  onClick={() => {
                    onSaveDefault(draft);
                    setMenu(false);
                  }}
                  className="block w-full px-3 py-2 text-left text-sm hover:bg-zinc-900"
                >
                  Save as default
                </button>
              </div>
            )}
          </div>
          <button onClick={cancel} className="ml-auto h-9 rounded-md border border-zinc-700 px-4 text-sm hover:bg-zinc-900">
            Cancel
          </button>
          <button onClick={ok} className="on-accent h-9 rounded-md bg-sky-600 px-5 text-sm font-medium hover:bg-sky-500">
            Ok
          </button>
        </div>
      </motion.div>
    </div>
  );
}
