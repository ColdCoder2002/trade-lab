"use client";

import { useEffect, useState } from "react";

import { Signed } from "@/components/fno/live/bits";
import { Gone } from "@/components/fno/phone/charts";
import { LEVEL_UNITS, UnitSwitch } from "@/components/fno/live/unit-switch";
import { Cap, NUM, Pill, Sheet, TopBar, contractName } from "@/components/fno/phone/ui";
import { useSim } from "@/components/fno/sim/sim-context";
import { checkExits, clampLots, exitPnl, levelFromPrice, levelToPrice, orderValue, trailOther, trailPoints, type LevelUnit, type TrailUnit } from "@/lib/fno/chain-view";
import type { FnoPaperApi } from "@/hooks/use-fno-paper";
import { f0, f2, findSide, pc, type LiveSnapshot } from "@/lib/fno/live";
import { orderRequest, type FnoProduct } from "@/lib/fno/paper";
import { quickLots, stepPrice, type PhoneView } from "@/lib/fno/phone";

type Action = "buy" | "sell";
const CHIPS = [1, 2, 3, 5, 10, 20];

/** Full-screen paper order for one option. */
export function PhoneOrder({
  snap,
  token,
  action: start,
  paper,
  go,
  back,
}: {
  snap: LiveSnapshot;
  token: string;
  action: Action;
  paper: FnoPaperApi;
  go: (v: PhoneView, replace?: boolean) => void;
  back: () => void;
}) {
  const [action, setAction] = useState<Action>(start);
  const [product, setProduct] = useState<FnoProduct>("MIS");
  const sim = useSim() !== null; // the simulator wallet is intraday only
  const placing = paper.place;
  const { reset } = placing;
  useEffect(() => reset(), [reset]);
  const [lots, setLots] = useState(1);
  const [limit, setLimit] = useState(false);
  const [price, setPrice] = useState<string | null>(null);
  const [sl, setSl] = useState<string | null>(null);
  const [tp, setTp] = useState<string | null>(null);
  const [trail, setTrail] = useState<string | null>(null);
  const [unit, setUnit] = useState<TrailUnit>("pts");
  const [slUnit, setSlUnit] = useState<LevelUnit>("price");
  const [tpUnit, setTpUnit] = useState<LevelUnit>("price");
  const [depth, setDepth] = useState(false);
  const found = findSide(snap.rows, token);
  if (!found) return <Gone back={back} />;
  const { row, side, q } = found;

  const ltp = Number(q.ltp);
  const typed = price === null ? NaN : Number(price);
  const at = limit ? (typed > 0 ? typed : 0) : ltp;
  const buy = action === "buy";
  const qty = lots * snap.lot_size;
  const value = orderValue(at, lots, snap.lot_size);
  const num = (v: string | null) => (v === null || v === "" ? null : Number(v));
  const level = (v: string | null, u: LevelUnit, kind: "stop" | "target") => {
    const n = num(v);
    return n === null ? null : levelToPrice(n, u, kind, buy, at, qty);
  };
  const exits = { sl: level(sl, slUnit, "stop"), target: level(tp, tpUnit, "target"), trail: trail === null ? null : trailPoints(Number(trail), unit, qty) };
  const unitSwitch = (label: string, kind: "stop" | "target", v: string | null, lvl: number | null, u: LevelUnit, set: (v: string) => void, setU: (u: LevelUnit) => void) => (
    <UnitSwitch
      label={`${label} in`}
      units={LEVEL_UNITS}
      value={u}
      disabled={v === null}
      onChange={(next) => {
        if (lvl !== null) set(levelFromPrice(lvl, next, kind, buy, at, qty).toFixed(2));
        setU(next);
      }}
    />
  );
  const problems = checkExits(action, at, exits);
  const start10 = (away: number) => Math.max(0.05, at * (1 + away)).toFixed(2);
  const slPnl = exits.sl !== null && exits.sl > 0 ? exitPnl(action, at, exits.sl, qty) : null;
  const tpPnl = exits.target !== null && exits.target > 0 ? exitPnl(action, at, exits.target, qty) : null;
  const rr = slPnl !== null && tpPnl !== null && slPnl < 0 ? tpPnl / -slPnl : null;
  const setLotsTo = (n: number) => setLots(clampLots(n));
  const dp = snap.depth?.token === token ? snap.depth : null;

  return (
    <div className="flex h-[calc(100dvh-var(--sim-top,0px))] flex-col overflow-hidden" data-testid="phone-order">
      <TopBar
        onBack={back}
        title={
          <>
            <b className="block truncate text-[15px]">{contractName(snap.expiry, row.strike, side)}</b>
            <span className={`${NUM} text-xs font-semibold`}>
              ₹{f2(q.ltp)} <Signed value={Number(q.change_pct ?? 0)}>{pc(q.change_pct)}</Signed>
            </span>
          </>
        }
        right={
          <span className="mr-2">
            <Pill onClick={() => setDepth(true)}>Depth</Pill>
          </span>
        }
      />
      <div className="fno-noscroll min-h-0 flex-1 overflow-y-auto px-3.5 pb-4 pt-1">
        <div className="grid grid-cols-2 gap-1 rounded-[14px] border border-f-ln bg-f-pn2 p-1" role="group" aria-label="Buy or sell">
          {(["buy", "sell"] as const).map((a) => (
            <button
              key={a}
              type="button"
              aria-pressed={action === a}
              onClick={() => setAction(a)}
              className={`rounded-[10px] py-2.5 text-[14.5px] font-extrabold transition-colors ${action === a ? (a === "buy" ? "bg-f-up text-black" : "bg-f-dn text-white") : "text-f-z"}`}
            >
              {a === "buy" ? "Buy" : "Sell"}
            </button>
          ))}
        </div>
        <div className="mx-0.5 mt-2.5 flex items-center justify-between">
          <div className="flex gap-1.5">
            <Pill on={product === "MIS"} onClick={() => setProduct("MIS")}>
              Intraday
            </Pill>
            {!sim && (
              <Pill on={product === "NRML"} onClick={() => setProduct("NRML")}>
                Overnight
              </Pill>
            )}
          </div>
          <span className={`${NUM} text-xs text-f-z`}>Lot size {snap.lot_size}</span>
        </div>

        <Card>
          <div className="flex justify-between">
            <Cap>Quantity</Cap>
            <span className={`${NUM} text-xs text-f-z`}>{qty} qty</span>
          </div>
          <Stepper value={String(lots)} unit={lots > 1 ? "lots" : "lot"} onDown={() => setLotsTo(lots - 1)} onUp={() => setLotsTo(lots + 1)} label="lots" />
          <div className="mt-3 grid grid-cols-6 gap-1.5" data-testid="quick-lots">
            {CHIPS.map((n) => (
              <button
                key={n}
                type="button"
                aria-label={`Add ${n} lot${n > 1 ? "s" : ""}`}
                onClick={() => setLots(quickLots(lots, n))}
                className={`${NUM} rounded-[9px] border border-f-ln2 py-1.5 text-[12.5px] font-bold text-f-mu active:bg-f-am active:text-f-on`}
              >
                +{n}
              </button>
            ))}
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <Cap>Price</Cap>
            <div className="flex gap-0.5 rounded-[9px] border border-f-ln bg-f-pn2 p-0.5" role="group" aria-label="Order type">
              {[false, true].map((v) => (
                <button
                  key={String(v)}
                  type="button"
                  aria-pressed={limit === v}
                  onClick={() => {
                    setLimit(v);
                    if (v && price === null) setPrice(f2(ltp));
                  }}
                  className={`rounded-[7px] px-4 py-1.5 text-xs font-bold ${limit === v ? "bg-f-am text-f-on" : "text-f-z"}`}
                >
                  {v ? "Limit" : "Market"}
                </button>
              ))}
            </div>
          </div>
          {limit ? (
            <Stepper
              value={price ?? ""}
              unit="tick 0.05"
              onDown={() => setPrice(f2(stepPrice(at || ltp, -1)))}
              onUp={() => setPrice(f2(stepPrice(at || ltp, 1)))}
              onType={(v) => setPrice(v.replace(/[^0-9.]/g, ""))}
              onDone={() => at > 0 && setPrice(f2(stepPrice(at, 0)))}
              label="price"
            />
          ) : (
            <div className="mt-3 flex items-center justify-between">
              <span className="text-f-mu">Fills at the live price</span>
              <b className={`${NUM} text-base`}>₹{f2(q.ltp)}</b>
            </div>
          )}
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <Cap>Exits</Cap>
            {rr !== null && <span className={`${NUM} rounded-full border border-f-ln2 px-2.5 py-0.5 text-[11.5px] text-f-mu`}>R : R <b className="text-f-tx">1 : {rr.toFixed(1)}</b></span>}
          </div>
          {exits.sl !== null && exits.target !== null && <RiskBar buy={buy} at={at} sl={exits.sl} tp={exits.target} />}
          <ExitRow
            label="Stop loss"
            value={sl}
            pnl={slPnl}
            note={slUnit !== "price" && exits.sl !== null ? `at ₹${f2(exits.sl)}` : undefined}
            onToggle={() => {
              setSlUnit("price");
              setSl(sl === null ? start10(buy ? -0.15 : 0.15) : null);
              if (sl !== null) setTrail(null);
            }}
            onChange={setSl}
            extra={unitSwitch("Stop loss", "stop", sl, exits.sl, slUnit, setSl, setSlUnit)}
          />
          <ExitRow
            label="Target"
            value={tp}
            pnl={tpPnl}
            note={tpUnit !== "price" && exits.target !== null ? `at ₹${f2(exits.target)}` : undefined}
            onToggle={() => {
              setTpUnit("price");
              setTp(tp === null ? start10(buy ? 0.25 : -0.2) : null);
            }}
            onChange={setTp}
            extra={unitSwitch("Target", "target", tp, exits.target, tpUnit, setTp, setTpUnit)}
          />
          <ExitRow
            label="Trailing SL"
            value={trail}
            hint={trail === null ? "Off" : unit === "pts" ? `= ₹${f2(trailOther(Number(trail), "pts", qty))}` : `= ${f2(trailOther(Number(trail), "rs", qty))} pts`}
            onToggle={() => {
              if (trail !== null) return setTrail(null);
              if (sl === null) setSl(start10(buy ? -0.15 : 0.15));
              setUnit("pts");
              setTrail(Math.max(0.05, at * 0.05).toFixed(2));
            }}
            onChange={setTrail}
            extra={
              <div className="flex gap-0.5 rounded-[8px] border border-f-ln bg-f-pn2 p-0.5" role="group" aria-label="Trailing step in">
                {(["pts", "rs"] as const).map((u) => (
                  <button
                    key={u}
                    type="button"
                    aria-pressed={unit === u}
                    disabled={trail === null}
                    onClick={() => {
                      if (u === unit || trail === null) return;
                      setTrail(trailOther(Number(trail), unit, qty).toFixed(2));
                      setUnit(u);
                    }}
                    className={`rounded-[6px] px-2.5 py-1 text-xs font-bold ${unit === u ? "bg-f-am text-f-on" : "text-f-z"}`}
                  >
                    {u === "pts" ? "pts" : "₹"}
                  </button>
                ))}
              </div>
            }
          />
          {problems.length > 0 && (
            <ul className="mt-2 text-[11.5px] text-f-dn" role="alert">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="flex-none border-t border-f-ln bg-f-bar px-3.5 pb-3.5 pt-2.5">
        <div className={`${NUM} mb-2.5 flex justify-between text-[12.5px]`}>
          <span>
            <span className="text-f-z">{buy ? "Premium to pay" : "Premium to receive"}</span> <b>₹{f0(value)}</b>
          </span>
          <span className="text-f-z">
            {lots} × {snap.lot_size}
          </span>
        </div>
        {placing.error && (
          <p className="mb-2 text-center text-xs text-f-dn" role="alert">
            {placing.error.message}
          </p>
        )}
        <button
          type="button"
          disabled={placing.isPending || problems.length > 0 || !(at > 0)}
          onClick={() =>
            placing.mutate(orderRequest({ token, action, product, lots, limit: limit ? at : null, stop: exits.sl, target: exits.target, trail: exits.trail }), {
              onSuccess: () => go({ name: "home", tab: "positions" }, true),
            })
          }
          data-testid="place-order"
          className={`flex w-full items-center justify-between rounded-[14px] px-[18px] py-3.5 text-[15px] font-extrabold disabled:cursor-not-allowed disabled:opacity-60 ${buy ? "bg-f-up text-black" : "bg-f-dn text-white"}`}
        >
          <span>
            {placing.isPending ? "Placing…" : `${buy ? "Buy" : "Sell"} ${lots} lot${lots > 1 ? "s" : ""}${exits.sl !== null || exits.target !== null ? " + exits" : ""}`}
          </span>
          <span className={NUM}>₹{f0(value)}</span>
        </button>
      </div>

      <Sheet open={depth} onClose={() => setDepth(false)} label="Market depth">
        <Cap>Market depth</Cap>
        {dp ? (
          <table className="mt-2 w-full border-collapse text-[13px]" data-testid="depth">
            <thead>
              <tr className="text-[11px] text-f-z">
                <th className="py-1 text-left font-medium">Bid</th>
                <th className="py-1 text-right font-medium">Qty</th>
                <th className="py-1 text-right font-medium">Offer</th>
                <th className="py-1 text-right font-medium">Qty</th>
              </tr>
            </thead>
            <tbody className={NUM}>
              {Array.from({ length: Math.max(dp.buy.length, dp.sell.length) }, (_, i) => (
                <tr key={i} className="border-t border-f-ln">
                  <td className="py-1.5 text-f-up">{dp.buy[i] ? f2(dp.buy[i].price) : ""}</td>
                  <td className="py-1.5 text-right text-f-z">{dp.buy[i] ? f0(dp.buy[i].qty) : ""}</td>
                  <td className="py-1.5 text-right text-f-dn">{dp.sell[i] ? f2(dp.sell[i].price) : ""}</td>
                  <td className="py-1.5 text-right text-f-z">{dp.sell[i] ? f0(dp.sell[i].qty) : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="py-6 text-center text-sm text-f-z">Loading depth…</p>
        )}
      </Sheet>
    </div>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return <div className="mt-2.5 rounded-2xl border border-f-ln bg-f-pn px-3.5 py-3">{children}</div>;
}

function Stepper({
  value,
  unit,
  onDown,
  onUp,
  onType,
  onDone,
  label,
}: {
  value: string;
  unit: string;
  onDown: () => void;
  onUp: () => void;
  onType?: (v: string) => void;
  onDone?: () => void;
  label: string;
}) {
  const btn = "grid h-[46px] w-[46px] place-items-center rounded-[14px] border border-f-ln2 bg-f-pn2 text-[22px] text-f-tx";
  return (
    <div className="mt-2.5 flex items-center justify-between">
      <button type="button" aria-label={`Less ${label}`} onClick={onDown} className={btn}>
        −
      </button>
      <div className="text-center">
        {onType ? (
          <input
            aria-label={label}
            inputMode="decimal"
            value={value}
            onChange={(e) => onType(e.target.value)}
            onBlur={onDone}
            onFocus={(e) => e.target.select()}
            data-testid={`step-${label}`}
            className={`${NUM} block w-[150px] border-b border-f-ln2 bg-transparent text-center text-[30px] font-extrabold leading-none tracking-tight outline-none focus:border-f-am`}
          />
        ) : (
          <b className={`${NUM} block text-[30px] font-extrabold leading-none tracking-tight`} data-testid={`step-${label}`}>
            {value}
          </b>
        )}
        <span className="text-[11px] text-f-z">{unit}</span>
      </div>
      <button type="button" aria-label={`More ${label}`} onClick={onUp} className={btn}>
        +
      </button>
    </div>
  );
}

/** Stop → entry → target on one bar: red for the risk, green for the reward. */
function RiskBar({ buy, at, sl, tp }: { buy: boolean; at: number; sl: number; tp: number }) {
  const lo = Math.min(sl, tp, at);
  const hi = Math.max(sl, tp, at);
  const pos = (v: number) => (hi > lo ? ((v - lo) / (hi - lo)) * 100 : 50);
  const seg = (a: number, b: number) => ({ left: `${Math.min(pos(a), pos(b))}%`, width: `${Math.abs(pos(a) - pos(b))}%` });
  return (
    <div className="mb-1 mt-3.5">
      <div className="relative h-2 rounded bg-f-pn2">
        <i className="absolute inset-y-0 rounded bg-f-dn" style={seg(sl, at)} />
        <i className="absolute inset-y-0 rounded bg-f-up" style={seg(at, tp)} />
        <i className="absolute -top-1 h-4 w-1 -translate-x-1/2 rounded-sm bg-f-tx" style={{ left: `${pos(at)}%` }} />
      </div>
      <div className={`${NUM} mt-1.5 flex justify-between text-[10.5px] text-f-z`}>
        <span>
          {buy ? "SL" : "Target"} {f2(lo)}
        </span>
        <span className="text-f-tx">Entry {f2(at)}</span>
        <span>
          {buy ? "Target" : "SL"} {f2(hi)}
        </span>
      </div>
    </div>
  );
}

function ExitRow({
  label,
  value,
  pnl = null,
  hint,
  note,
  onToggle,
  onChange,
  extra,
}: {
  label: string;
  value: string | null;
  pnl?: number | null;
  hint?: string;
  note?: string;
  onToggle: () => void;
  onChange: (v: string) => void;
  extra?: React.ReactNode;
}) {
  const on = value !== null;
  return (
    <div className="mt-2 flex items-center gap-2.5 border-t border-f-ln pt-2.5">
      <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={onToggle} className={`relative h-[21px] w-9 flex-none rounded-full transition-colors ${on ? "bg-f-am" : "bg-f-ln2"}`}>
        <span className={`absolute top-[2.5px] h-4 w-4 rounded-full transition-[left] ${on ? "left-[17.5px] bg-f-on" : "left-[2.5px] bg-f-z"}`} />
      </button>
      <div className="min-w-0 flex-1">
        <b className="text-[13.5px]">{label}</b>
        <div className={`${NUM} text-[11.5px] font-semibold ${pnl === null ? "text-f-z" : pnl >= 0 ? "text-f-up" : "text-f-dn"}`}>
          {pnl !== null ? `${pnl >= 0 ? "+" : "−"}₹${f0(Math.abs(pnl))}${note ? ` · ${note}` : ""}` : (hint ?? (on ? "" : "Off"))}
        </div>
      </div>
      {extra}
      <input
        aria-label={`${label} price`}
        inputMode="decimal"
        value={value ?? ""}
        disabled={!on}
        onChange={(e) => onChange(e.target.value.replace(/[^0-9.]/g, ""))}
        className={`${NUM} h-9 w-[84px] rounded-[9px] border border-f-ln2 bg-f-pn2 px-2 text-right font-semibold disabled:opacity-30`}
      />
    </div>
  );
}
