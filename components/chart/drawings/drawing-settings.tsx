"use client";

import { motion } from "motion/react";
import { useRef, useState } from "react";

import { fromIstInput, toIstInput } from "@/lib/drawings/ist";
import { ICONS, toolByKind } from "@/lib/drawings/tools";
import type { DrawStyle, Drawing, Level } from "@/lib/drawings/types";
import type { Timeframes } from "@/lib/indicators/studies";
import { ColorPicker } from "@/components/common/color-picker";
import { Icon } from "@/components/chart/drawings/drawing-rail";

const field = "h-9 rounded-md border border-zinc-700 bg-transparent px-2 text-sm outline-none focus:border-sky-500";

/** Floating bar over the chart for the selected drawing (TradingView style). */
export function DrawingToolbar({
  d,
  onStyle,
  onSettings,
  onLock,
  onRemove,
}: {
  d: Drawing;
  onStyle: (s: Partial<DrawStyle>) => void;
  onSettings: () => void;
  onLock: () => void;
  onRemove: () => void;
}) {
  const tool = toolByKind(d.kind);
  const btn = "grid h-8 w-8 place-items-center rounded-md text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100";
  return (
    <motion.div
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      role="toolbar"
      aria-label={`${tool?.label ?? "Drawing"} toolbar`}
      onPointerDown={(e) => e.stopPropagation()}
      className="absolute left-1/2 top-12 z-20 flex -translate-x-1/2 items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950/95 px-1.5 py-1 shadow-xl"
    >
      <ColorPicker
        compact
        label="Line"
        value={d.style.color}
        onChange={(color) => onStyle({ color })}
        width={d.style.width}
        onWidth={(width) => onStyle({ width })}
        line={d.style.line}
        onLine={(line) => onStyle({ line })}
      />
      <span className="px-1 text-xs tabular-nums text-zinc-400">{d.style.width}px</span>
      <span className="mx-0.5 h-5 w-px bg-zinc-800" />
      <button type="button" onClick={onSettings} aria-label="Drawing settings" title="Settings" className={btn}>
        <Icon d={ICONS.gear} className="h-5 w-5" />
      </button>
      <button type="button" onClick={onLock} aria-label={d.locked ? "Unlock drawing" : "Lock drawing"} title={d.locked ? "Unlock" : "Lock"} aria-pressed={d.locked} className={`${btn} ${d.locked ? "text-amber-300" : ""}`}>
        <Icon d={d.locked ? ICONS.lock : ICONS.unlock} className="h-5 w-5" />
      </button>
      <button type="button" onClick={onRemove} aria-label="Remove drawing" title="Remove" className={btn}>
        <Icon d={ICONS.trash} className="h-5 w-5" />
      </button>
    </motion.div>
  );
}

const TF: [keyof Timeframes, string][] = [
  ["minutes", "Minutes (15m)"],
  ["hours", "Hours (1h, 2h, 4h)"],
  ["days", "Days (1D)"],
  ["weeks", "Weeks (1W)"],
  ["months", "Months (1M)"],
];

type Tab = "style" | "text" | "coords" | "visibility";

/** Settings dialog for one drawing. Changes preview live; Cancel restores. */
export function DrawingSettings({
  d,
  initialTab = "style",
  onPreview,
  onOk,
  onCancel,
}: {
  d: Drawing;
  initialTab?: "style" | "text";
  onPreview: (d: Drawing) => void;
  onOk: (d: Drawing) => void;
  onCancel: () => void;
}) {
  const tool = toolByKind(d.kind);
  const opts = tool?.options ?? {};
  const original = useRef(d);
  const [draft, setDraft] = useState(d);
  const [tab, setTab] = useState<Tab>(initialTab);
  const levels: Level[] = draft.style.levels.length ? draft.style.levels : (opts.levels ?? []);
  const setLevel = (i: number, l: Partial<Level>) => style({ levels: levels.map((x, j) => (j === i ? { ...x, ...l } : x)) });
  const update = (next: Drawing) => {
    setDraft(next);
    onPreview(next);
  };
  const style = (s: Partial<DrawStyle>) => update({ ...draft, style: { ...draft.style, ...s } });
  const cancel = () => {
    onPreview(original.current);
    onCancel();
  };
  const tabs: [Tab, string][] = [
    ["style", "Style"],
    ...(opts.text === false ? [] : ([["text", "Text"]] as [Tab, string][])),
    ...(tool?.screen || tool?.clicks === "free" ? [] : ([["coords", "Coordinates"]] as [Tab, string][])),
    ["visibility", "Visibility"],
  ];
  const check = (label: string, value: boolean, set: (v: boolean) => void) => (
    <label className="flex items-center gap-3 py-1.5 text-sm">
      <input type="checkbox" checked={value} onChange={(e) => set(e.target.checked)} className="h-4 w-4 accent-sky-500" />
      {label}
    </label>
  );

  return (
    <div className="absolute inset-0 z-[90] flex items-center justify-center bg-black/30 p-4" onMouseDown={cancel}>
      <motion.div
        role="dialog"
        aria-label={`${tool?.label ?? "Drawing"} settings`}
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
          <h2 className="text-lg font-semibold">{tool?.label}</h2>
          <button onClick={cancel} aria-label="Close settings" className="grid h-8 w-8 place-items-center rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-white">
            ✕
          </button>
        </div>
        <div className="mt-3 flex gap-5 overflow-x-auto border-b border-zinc-800 px-6" role="tablist">
          {tabs.map(([id, label]) => (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`relative shrink-0 pb-2 text-[15px] font-medium ${tab === id ? "text-white" : "text-zinc-500 hover:text-zinc-200"}`}
            >
              {label}
              {tab === id && <span className="absolute inset-x-0 -bottom-px h-0.5 rounded bg-zinc-100" />}
            </button>
          ))}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-3">
          {tab === "style" && (
            <div className="space-y-1">
              <div className="flex items-center justify-between py-1.5">
                <span className="text-sm">Line</span>
                <ColorPicker
                  label="Line"
                  value={draft.style.color}
                  onChange={(color) => style({ color })}
                  width={draft.style.width}
                  onWidth={(width) => style({ width })}
                  line={draft.style.line}
                  onLine={(line) => style({ line })}
                />
              </div>
              {opts.extend && (
                <>
                  {check("Extend left", draft.style.extendLeft, (v) => style({ extendLeft: v }))}
                  {check("Extend right", draft.style.extendRight, (v) => style({ extendRight: v }))}
                </>
              )}
              {opts.priceLabel && check("Price label on the scale", draft.style.showPrice, (v) => style({ showPrice: v }))}
              {opts.arrows && (
                <>
                  {check("Arrow at start", draft.style.arrowStart, (v) => style({ arrowStart: v }))}
                  {check("Arrow at end", draft.style.arrowEnd, (v) => style({ arrowEnd: v }))}
                </>
              )}
              {opts.fill && (
                <div className="flex items-center justify-between py-1.5">
                  {check("Background", draft.style.fillOn, (v) => style({ fillOn: v }))}
                  <ColorPicker label="Background" value={draft.style.fill} onChange={(fill) => style({ fill })} />
                </div>
              )}
              {opts.labels && check("Labels", draft.style.labels, (v) => style({ labels: v }))}
              {opts.reverse && check("Reverse", draft.style.reverse, (v) => style({ reverse: v }))}
              {opts.qty && (
                <label className="flex items-center justify-between py-1.5 text-sm">
                  Quantity (shares)
                  <input
                    type="number"
                    min={0}
                    max={10000000}
                    aria-label="Quantity"
                    value={draft.style.qty}
                    onChange={(e) => style({ qty: Math.max(0, Math.min(10000000, Math.round(Number(e.target.value) || 0))) })}
                    className={`${field} w-28 tabular-nums`}
                  />
                </label>
              )}
              {levels.length > 0 && (
                <div className="pt-2">
                  <p className="pb-1 text-xs font-medium uppercase tracking-wider text-zinc-500">Levels</p>
                  <div className="grid grid-cols-2 gap-x-3">
                    {levels.map((l, i) => (
                      <div key={i} className="flex items-center gap-1.5 py-1">
                        <input type="checkbox" aria-label={`Level ${i + 1} visible`} checked={l.visible} onChange={(e) => setLevel(i, { visible: e.target.checked })} className="h-4 w-4 accent-sky-500" />
                        <input
                          type="number"
                          step="any"
                          aria-label={`Level ${i + 1} value`}
                          value={l.value}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (Number.isFinite(v) && v >= -100 && v <= 100) setLevel(i, { value: v });
                          }}
                          className={`${field} h-8 w-20 tabular-nums`}
                        />
                        <ColorPicker compact label={`Level ${l.value}`} value={l.color} onChange={(color) => setLevel(i, { color })} />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
          {tab === "text" && (
            <div className="space-y-3 py-1">
              <textarea
                value={draft.style.text}
                maxLength={500}
                onChange={(e) => style({ text: e.target.value })}
                placeholder="Add text"
                aria-label="Drawing text"
                rows={3}
                className="w-full rounded-md border border-zinc-700 bg-transparent p-2 text-sm outline-none focus:border-sky-500"
              />
              <div className="flex items-center gap-3">
                <ColorPicker label="Text" value={draft.style.textColor} onChange={(textColor) => style({ textColor })} />
                <select aria-label="Font size" value={draft.style.fontSize} onChange={(e) => style({ fontSize: Number(e.target.value) })} className={`${field} bg-zinc-950`}>
                  {[10, 11, 12, 14, 16, 20, 24, 28, 32, 40].map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}
          {tab === "coords" && (
            <div className="space-y-3 py-1">
              {draft.points.map((pt, i) => (
                <div key={i} className="flex flex-wrap items-center gap-2">
                  <span className="w-6 text-sm text-zinc-500">#{i + 1}</span>
                  {d.kind !== "vline" && (
                    <input
                      type="number"
                      step="any"
                      aria-label={`Point ${i + 1} price`}
                      value={pt.p}
                      onChange={(e) => {
                        const p = Number(e.target.value);
                        if (!Number.isFinite(p)) return;
                        update({ ...draft, points: draft.points.map((x, j) => (j === i ? { ...x, p } : x)) });
                      }}
                      className={`${field} w-32 tabular-nums`}
                    />
                  )}
                  {d.kind !== "hline" && (
                    <input
                      type="datetime-local"
                      aria-label={`Point ${i + 1} time (IST)`}
                      value={toIstInput(pt.t)}
                      onChange={(e) => {
                        const t = fromIstInput(e.target.value);
                        if (t === null || t < 0) return;
                        update({ ...draft, points: draft.points.map((x, j) => (j === i ? { ...x, t } : x)) });
                      }}
                      className={`${field} bg-zinc-950`}
                    />
                  )}
                </div>
              ))}
            </div>
          )}
          {tab === "visibility" && (
            <div className="py-1">
              <p className="pb-2 text-xs text-zinc-500">Show this drawing on these candle sizes.</p>
              {TF.map(([k, label]) => check(label, draft.show[k], (v) => update({ ...draft, show: { ...draft.show, [k]: v } })))}
            </div>
          )}
        </div>
        <div className="flex items-center gap-2 border-t border-zinc-800 px-6 py-4">
          <button onClick={cancel} className="ml-auto h-9 rounded-md border border-zinc-700 px-4 text-sm hover:bg-zinc-900">
            Cancel
          </button>
          <button onClick={() => onOk(draft)} className="on-accent h-9 rounded-md bg-sky-600 px-5 text-sm font-medium hover:bg-sky-500">
            Ok
          </button>
        </div>
      </motion.div>
    </div>
  );
}
