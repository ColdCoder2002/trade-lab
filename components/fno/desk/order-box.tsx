"use client";

import { useEffect, useState } from "react";

import { useSim } from "@/components/fno/sim/sim-context";
import type { FnoPaperApi } from "@/hooks/use-fno-paper";
import { LEVEL_UNITS, UnitSwitch } from "@/components/fno/live/unit-switch";
import { checkExits, clampLots, exitPnl, levelFromPrice, levelToPrice, orderValue, trailOther, trailPoints, type LevelUnit, type TrailUnit } from "@/lib/fno/chain-view";
import { expiryLong, f0, f2, findSide, sideLabel, type LiveSnapshot, type Side } from "@/lib/fno/live";
import { orderRequest, type FnoProduct } from "@/lib/fno/paper";

export type Action = "buy" | "sell";
const UNIT_TAG: Record<LevelUnit, string | undefined> = { price: undefined, pts: "pts", rs: "₹" };

export type OrderTarget = { token: string; strike: string; side: Side; expiry: string; action: Action };

/** Paper order ticket for one option. */
export function OrderBox({ snap, target, paper, onClose }: { snap: LiveSnapshot; target: OrderTarget; paper: FnoPaperApi; onClose: () => void }) {
  const [action, setAction] = useState<Action>(target.action);
  const [product, setProduct] = useState<FnoProduct>("MIS");
  const sim = useSim() !== null;
  const [lots, setLots] = useState(1);
  const [limit, setLimit] = useState(false);
  const [price, setPrice] = useState("");
  const [sl, setSl] = useState<string | null>(null);
  const [tp, setTp] = useState<string | null>(null);
  const [trail, setTrail] = useState<string | null>(null);
  const [trailUnit, setTrailUnit] = useState<TrailUnit>("pts");
  const [slUnit, setSlUnit] = useState<LevelUnit>("price");
  const [tpUnit, setTpUnit] = useState<LevelUnit>("price");
  const found = findSide(snap.rows, target.token);
  const ltp = found ? Number(found.q.ltp) : 0;
  const at = limit && Number(price) > 0 ? Number(price) : ltp;
  const exp = snap.expiries.find((e) => e.date === target.expiry);

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);

  const buy = action === "buy";
  const qty = lots * snap.lot_size;
  const level = (v: string | null, unit: LevelUnit, kind: "stop" | "target") => (v === null ? null : levelToPrice(Number(v), unit, kind, buy, at, qty));
  const exits = { sl: level(sl, slUnit, "stop"), target: level(tp, tpUnit, "target"), trail: trail === null ? null : trailPoints(Number(trail), trailUnit, qty) };
  // the stop / target in the other units under its box
  const unitRow = (label: string, kind: "stop" | "target", lvl: number | null, unit: LevelUnit, set: (v: string) => void, setUnit: (u: LevelUnit) => void) => (
    <div className="flex items-center justify-end gap-2 text-[11px] text-f-z">
      {lvl !== null && (
        <span className="font-fmono tabular-nums">
          at ₹{f2(lvl)} · {f2(levelFromPrice(lvl, "pts", kind, buy, at, qty))} pts
        </span>
      )}
      <UnitSwitch
        label={`${label} in`}
        units={LEVEL_UNITS}
        value={unit}
        onChange={(u) => {
          if (lvl !== null) set(levelFromPrice(lvl, u, kind, buy, at, qty).toFixed(2));
          setUnit(u);
        }}
      />
    </div>
  );
  const problems = checkExits(action, at, exits);
  // a fresh stop / target starts 10% away from the price, on the right side
  const start = (away: number) => Math.max(0.05, at * (1 + away)).toFixed(2);
  const placing = paper.place;
  const submit = () =>
    placing.mutate(
      orderRequest({ token: target.token, action, product, lots, limit: limit ? Number(price) : null, stop: exits.sl, target: exits.target, trail: exits.trail }),
      { onSuccess: onClose },
    );
  return (
    <div className="fixed inset-0 z-[90] grid place-items-center bg-black/40" onClick={onClose}>
      <div
        role="dialog"
        aria-label="Order"
        data-testid="order-box"
        onClick={(e) => e.stopPropagation()}
        className="fno-noscroll max-h-[calc(100dvh-24px)] w-[360px] overflow-y-auto rounded-xl border border-f-ln2 bg-f-pn text-f-tx shadow-2xl"
      >
        <div className="flex items-start justify-between border-b border-f-ln px-4 py-3">
          <div>
            <b className="text-[15px]">
              NIFTY {f0(target.strike)} <span className={target.side === "ce" ? "text-f-ce" : "text-f-pe"}>{sideLabel(target.side)}</span>
            </b>
            <div className="text-xs text-f-mu">{exp ? expiryLong(exp) : target.expiry}</div>
          </div>
          <div className="text-right">
            <div className="font-fmono text-[15px] font-semibold tabular-nums">{f2(ltp)}</div>
            <button type="button" onClick={onClose} aria-label="Close" className="text-xs text-f-z hover:text-f-tx">
              Close ✕
            </button>
          </div>
        </div>

        <div className="space-y-3 px-4 py-3">
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-f-pn2 p-1" role="group" aria-label="Buy or sell">
            {(["buy", "sell"] as const).map((a) => (
              <button
                key={a}
                type="button"
                aria-pressed={action === a}
                onClick={() => setAction(a)}
                className={`rounded-md py-1.5 text-sm font-bold ${action === a ? (a === "buy" ? "bg-f-up text-white" : "bg-f-dn text-white") : "text-f-mu hover:text-f-tx"}`}
              >
                {a === "buy" ? "Buy" : "Sell"}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-1 text-xs font-bold" role="group" aria-label="Product">
            {(
              [
                ["MIS", "Intraday"],
                ["NRML", "Overnight"],
              ] as const
            ).map(([p, label]) => (
              <button
                key={p}
                type="button"
                aria-pressed={product === p}
                disabled={sim && p === "NRML"}
                title={sim && p === "NRML" ? "The simulator replays one day: intraday only" : undefined}
                onClick={() => setProduct(p)}
                className={`rounded-md border py-1.5 disabled:cursor-not-allowed disabled:opacity-40 ${product === p ? "border-f-am bg-f-am text-f-on" : "border-f-ln2 text-f-mu hover:text-f-tx"}`}
              >
                {label}
              </button>
            ))}
          </div>

          <label className="flex items-center justify-between text-sm">
            <span className="text-f-mu">Lots</span>
            <span className="flex items-center gap-1">
              <button type="button" aria-label="One lot less" onClick={() => setLots((n) => clampLots(n - 1))} className="h-8 w-8 rounded-md border border-f-ln2 hover:bg-f-pn2">
                −
              </button>
              <input
                aria-label="Lots"
                inputMode="numeric"
                value={lots}
                onChange={(e) => setLots(clampLots(Number(e.target.value)))}
                className="h-8 w-14 rounded-md border border-f-ln2 bg-f-bg text-center font-fmono tabular-nums"
              />
              <button type="button" aria-label="One lot more" onClick={() => setLots((n) => clampLots(n + 1))} className="h-8 w-8 rounded-md border border-f-ln2 hover:bg-f-pn2">
                +
              </button>
            </span>
          </label>
          <div className="text-right text-xs text-f-z">Qty {lots * snap.lot_size} · lot size {snap.lot_size}</div>

          <div className="flex items-center justify-between text-sm">
            <span className="text-f-mu">Price</span>
            <div className="flex gap-0.5 rounded-[7px] bg-f-pn2 p-0.5" role="group" aria-label="Order type">
              {[
                ["Market", false],
                ["Limit", true],
              ].map(([label, v]) => (
                <button
                  key={String(label)}
                  type="button"
                  aria-pressed={limit === v}
                  onClick={() => {
                    setLimit(v as boolean);
                    if (v && !price) setPrice(ltp.toFixed(2));
                  }}
                  className={`rounded-[5px] px-2.5 py-1 text-xs font-bold ${limit === v ? "bg-f-am text-f-on" : "text-f-mu hover:text-f-tx"}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          {limit && (
            <input
              aria-label="Limit price"
              inputMode="decimal"
              value={price}
              onChange={(e) => setPrice(e.target.value.replace(/[^0-9.]/g, ""))}
              className="h-9 w-full rounded-md border border-f-ln2 bg-f-bg px-2 text-right font-fmono tabular-nums"
            />
          )}

          <div className="space-y-2 border-t border-f-ln pt-3">
            <ExitRow
              label="Stop loss"
              value={sl}
              onToggle={() => {
                setSlUnit("price");
                setSl(sl === null ? start(buy ? -0.1 : 0.1) : null);
                if (sl !== null) setTrail(null);
              }}
              onChange={setSl}
              pnl={exits.sl !== null && exits.sl > 0 ? exitPnl(action, at, exits.sl, qty) : null}
              unit={UNIT_TAG[slUnit]}
            />
            {sl !== null && unitRow("Stop loss", "stop", exits.sl, slUnit, setSl, setSlUnit)}
            <ExitRow
              label="Target"
              value={tp}
              onToggle={() => {
                setTpUnit("price");
                setTp(tp === null ? start(buy ? 0.2 : -0.2) : null);
              }}
              onChange={setTp}
              pnl={exits.target !== null && exits.target > 0 ? exitPnl(action, at, exits.target, qty) : null}
              unit={UNIT_TAG[tpUnit]}
            />
            {tp !== null && unitRow("Target", "target", exits.target, tpUnit, setTp, setTpUnit)}
            <ExitRow
              label="Trailing SL"
              hint="moves the stop by this step each time the price moves that much your way"
              value={trail}
              onToggle={() => {
                if (trail !== null) return setTrail(null);
                if (sl === null) setSl(start(buy ? -0.1 : 0.1));
                setTrailUnit("pts");
                setTrail(Math.max(0.05, at * 0.05).toFixed(2));
              }}
              onChange={setTrail}
              unit={trailUnit === "pts" ? "pts" : "₹"}
            />
            {trail !== null && (
              <div className="flex items-center justify-end gap-2 text-[11px] text-f-z">
                <span className="font-fmono tabular-nums">
                  = {trailUnit === "pts" ? `₹${f2(trailOther(Number(trail), "pts", qty))}` : `${f2(trailOther(Number(trail), "rs", qty))} pts`}
                </span>
                <div className="flex gap-0.5 rounded-[6px] bg-f-pn2 p-0.5" role="group" aria-label="Trailing step in">
                  {(["pts", "rs"] as const).map((u) => (
                    <button
                      key={u}
                      type="button"
                      aria-pressed={trailUnit === u}
                      onClick={() => {
                        if (u === trailUnit) return;
                        setTrail(trailOther(Number(trail), trailUnit, qty).toFixed(2));
                        setTrailUnit(u);
                      }}
                      className={`rounded px-1.5 py-0.5 font-bold ${trailUnit === u ? "bg-f-am text-f-on" : "hover:text-f-tx"}`}
                    >
                      {u === "pts" ? "Points" : "₹"}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {problems.length > 0 && (
              <ul className="text-[11px] text-f-dn" role="alert">
                {problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex items-center justify-between border-t border-f-ln pt-3 text-sm">
            <span className="text-f-mu">{buy ? "Premium to pay" : "Premium to receive"}</span>
            <b className="font-fmono tabular-nums">₹{f2(orderValue(at, lots, snap.lot_size))}</b>
          </div>
        </div>

        <div className="border-t border-f-ln px-4 py-3">
          {placing.error && (
            <p className="mb-2 text-xs text-f-dn" role="alert">
              {placing.error.message}
            </p>
          )}
          <button
            type="button"
            disabled={placing.isPending || problems.length > 0 || !(at > 0)}
            onClick={submit}
            data-testid="place-order"
            className={`w-full rounded-lg py-2.5 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-60 ${buy ? "bg-f-up" : "bg-f-dn"}`}
          >
            {placing.isPending ? "Placing…" : `${buy ? "Buy" : "Sell"} ${lots} lot${lots > 1 ? "s" : ""}`}
          </button>
        </div>
      </div>
    </div>
  );
}

function ExitRow({
  label,
  hint,
  value,
  onToggle,
  onChange,
  pnl = null,
  unit,
}: {
  label: string;
  hint?: string;
  value: string | null;
  onToggle: () => void;
  onChange: (v: string) => void;
  pnl?: number | null;
  unit?: string;
}) {
  const on = value !== null;
  return (
    <div className="flex items-center gap-2 text-sm">
      <label className="flex flex-1 cursor-pointer items-center gap-2" title={hint}>
        <input type="checkbox" checked={on} onChange={onToggle} className="h-4 w-4 accent-current" />
        <span className={on ? "text-f-tx" : "text-f-mu"}>{label}</span>
      </label>
      {on && (
        <>
          {pnl !== null && (
            <span className={`font-fmono text-[11px] tabular-nums ${pnl >= 0 ? "text-f-up" : "text-f-dn"}`}>
              {pnl >= 0 ? "+" : "−"}₹{f2(Math.abs(pnl))}
            </span>
          )}
          <span className="relative">
            <input
              aria-label={label}
              inputMode="decimal"
              value={value}
              onChange={(e) => onChange(e.target.value.replace(/[^0-9.]/g, ""))}
              className={`h-8 w-24 rounded-md border border-f-ln2 bg-f-bg text-right font-fmono tabular-nums ${unit ? "pl-2 pr-8" : "px-2"}`}
            />
            {unit && <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-f-z">{unit}</span>}
          </span>
        </>
      )}
    </div>
  );
}
