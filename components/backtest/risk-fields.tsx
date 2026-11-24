"use client";

import { TRAIL_LABEL, trailOf, type Toggle } from "@/lib/backtest/form";
import { TRAIL_TERM, type Term } from "@/lib/backtest/glossary";
import type {
  Breakeven,
  Stop,
  TrailKind,
  Trailing,
} from "@/lib/backtest/types";
import { Check, Label, Select, TextInput } from "@/components/backtest/fields";
import { Info } from "@/components/backtest/info";

function Num({
  value,
  onChange,
  label,
  step = "any",
}: {
  value: number;
  onChange: (v: number) => void;
  label: string;
  step?: string;
}) {
  return (
    <TextInput
      type="number"
      step={step}
      min={0}
      aria-label={label}
      value={Number.isFinite(value) ? value : ""}
      onChange={(e) => onChange(Number(e.target.value))}
    />
  );
}

function Header<T>({
  title,
  term,
  t,
  onChange,
}: {
  title: string;
  term: Term;
  t: Toggle<T>;
  onChange: (t: Toggle<T>) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="flex items-center gap-1.5">
        <Check checked={t.on} onChange={(on) => onChange({ ...t, on })}>
          {title}
        </Check>
        <Info term={term} label={title} />
      </span>
      {t.fromStrategy && (
        <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400">
          {t.on ? "strategy's value" : "strategy suggests"}
        </span>
      )}
    </div>
  );
}

const STOP_KINDS = [
  { value: "pct" as const, label: "%" },
  { value: "points" as const, label: "Points" },
  { value: "atr" as const, label: "ATR ×" },
];

export function StopField({
  title,
  term,
  t,
  onChange,
}: {
  title: string;
  term: Term;
  t: Toggle<Stop>;
  onChange: (t: Toggle<Stop>) => void;
}) {
  const set = (v: Partial<Stop>) =>
    onChange({ ...t, value: { ...t.value, ...v } });
  return (
    <div className="space-y-1.5">
      <Header title={title} term={term} t={t} onChange={onChange} />
      {t.on && (
        <div className="grid grid-cols-3 gap-2">
          <Select
            label={`${title} type`}
            value={t.value.kind}
            options={STOP_KINDS}
            onChange={(kind) => set({ kind })}
          />
          <Num
            label={`${title} value`}
            value={t.value.value}
            onChange={(value) => set({ value })}
          />
          {t.value.kind === "atr" && (
            <Num
              label={`${title} ATR period`}
              step="1"
              value={t.value.atr_period ?? 14}
              onChange={(atr_period) => set({ atr_period })}
            />
          )}
        </div>
      )}
    </div>
  );
}

const KINDS = (Object.keys(TRAIL_LABEL) as TrailKind[]).map((k) => ({
  value: k,
  label: TRAIL_LABEL[k],
}));

export function TrailingField({
  t,
  onChange,
}: {
  t: Toggle<Trailing>;
  onChange: (t: Toggle<Trailing>) => void;
}) {
  const v = t.value;
  const set = (patch: Record<string, unknown>) =>
    onChange({ ...t, value: { ...v, ...patch } as Trailing });
  return (
    <div className="space-y-1.5">
      <Header
        title="Trailing stop-loss"
        term="trailing"
        t={t}
        onChange={onChange}
      />
      {t.on && (
        <div className="space-y-2">
          <div className="flex items-center gap-1.5">
            <div className="flex-1">
              <Select
                label="Trailing type"
                value={v.kind}
                options={KINDS}
                onChange={(kind) =>
                  onChange({
                    ...t,
                    value: {
                      ...trailOf(kind),
                      activation_pct: trailOf(kind).activation_pct ?? v.activation_pct,
                      basis: v.basis,
                    },
                  })
                }
              />
            </div>
            <Info term={TRAIL_TERM[v.kind]} label={TRAIL_LABEL[v.kind]} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            {(v.kind === "pct" || v.kind === "points") && (
              <Label text={v.kind === "pct" ? "Trail %" : "Trail points"}>
                <Num
                  label="Trail distance"
                  value={v.value}
                  onChange={(value) => set({ value })}
                />
              </Label>
            )}
            {v.kind === "atr" && (
              <>
                <Label text="k (× ATR)">
                  <Num
                    label="ATR multiple"
                    value={v.value}
                    onChange={(value) => set({ value })}
                  />
                </Label>
                <Label text="ATR period">
                  <Num
                    label="Trailing ATR period"
                    step="1"
                    value={v.atr_period}
                    onChange={(atr_period) => set({ atr_period })}
                  />
                </Label>
              </>
            )}
            {v.kind === "indicator_exit" && (
              <>
                <Label text="Average">
                  <Select
                    label="Moving average"
                    value={v.ma}
                    options={[
                      { value: "ema", label: "EMA" },
                      { value: "sma", label: "SMA" },
                    ]}
                    onChange={(ma) => set({ ma })}
                  />
                </Label>
                <Label text="Period">
                  <Num
                    label="MA period"
                    step="1"
                    value={v.period}
                    onChange={(period) => set({ period })}
                  />
                </Label>
              </>
            )}
            {v.kind === "indicator_level" && (
              <>
                <Label text="Line">
                  <Select
                    label="Trailing line"
                    value={v.level}
                    options={[
                      { value: "supertrend", label: "Supertrend" },
                      { value: "psar", label: "Parabolic SAR" },
                    ]}
                    onChange={(level) => set({ level })}
                  />
                </Label>
                {v.level === "supertrend" && (
                  <Label text="Period / mult">
                    <div className="grid grid-cols-2 gap-1">
                      <Num
                        label="Supertrend period"
                        step="1"
                        value={v.period}
                        onChange={(period) => set({ period })}
                      />
                      <Num
                        label="Supertrend multiplier"
                        value={v.mult}
                        onChange={(mult) => set({ mult })}
                      />
                    </div>
                  </Label>
                )}
              </>
            )}
            {v.kind === "step" && (
              <>
                <Label text="Every +% profit">
                  <Num
                    label="Step size"
                    value={v.value}
                    onChange={(value) => set({ value })}
                  />
                </Label>
                <Label text="Lift SL by %">
                  <Num
                    label="Step lift"
                    value={v.lift}
                    onChange={(lift) => set({ lift })}
                  />
                </Label>
              </>
            )}
            <Label text="Start after +%" term="activation">
              <Num
                label="Activation"
                value={v.activation_pct ?? 0}
                onChange={(activation_pct) => set({ activation_pct })}
              />
            </Label>
            <Label text="Trail from" term="basis">
              <Select
                label="Trail basis"
                value={v.basis ?? "high"}
                options={[
                  { value: "high", label: "Best high / low" },
                  { value: "close", label: "Best close" },
                ]}
                onChange={(basis) => set({ basis })}
              />
            </Label>
          </div>
        </div>
      )}
    </div>
  );
}

export function BreakevenField({
  t,
  onChange,
}: {
  t: Toggle<Breakeven>;
  onChange: (t: Toggle<Breakeven>) => void;
}) {
  return (
    <div className="space-y-1.5">
      <Header
        title="Move SL to breakeven"
        term="breakeven"
        t={t}
        onChange={onChange}
      />
      {t.on && (
        <div className="grid grid-cols-2 items-end gap-2">
          <Label text="At profit %">
            <Num
              label="Breakeven trigger"
              value={t.value.trigger_pct}
              onChange={(trigger_pct) =>
                onChange({ ...t, value: { ...t.value, trigger_pct } })
              }
            />
          </Label>
          <Check
            checked={!!t.value.plus_charges}
            onChange={(plus_charges) =>
              onChange({ ...t, value: { ...t.value, plus_charges } })
            }
          >
            + charges
          </Check>
        </div>
      )}
    </div>
  );
}
