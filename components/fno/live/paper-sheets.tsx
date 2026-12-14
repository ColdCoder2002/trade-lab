"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { LEVEL_UNITS, TRAIL_UNITS, UnitSwitch } from "@/components/fno/live/unit-switch";
import { NUM, Sheet, pnlTone } from "@/components/fno/phone/ui";
import type { FnoPaperApi } from "@/hooks/use-fno-paper";
import { useSim } from "@/components/fno/sim/sim-context";
import { PAPER_CLIENT } from "@/lib/api";
import { exitPnl, levelFromPrice, levelToPrice, trailOther, trailPoints, type LevelUnit, type TrailUnit } from "@/lib/fno/chain-view";
import { f2 } from "@/lib/fno/live";
import { CHARGE_NAMES, closedByText, exitsProblem, optionName, roleLabel, type FnoOrder, type FnoPosition, type FnoTrip } from "@/lib/fno/paper";
import { stepPrice } from "@/lib/fno/phone";

const hhmm = (ts: number) => new Date(ts * 1000).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });
const rs = (v: number, sign = true) => `${sign && v > 0 ? "+" : v < 0 ? "−" : ""}₹${Math.abs(v).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const lotsOf = (qty: number, size: number) => {
  const n = Math.abs(qty) / size;
  return `${n} lot${n === 1 ? "" : "s"}`;
};
const productText = (p: string) => (p === "MIS" ? "Intraday" : "Overnight");
const num = (v: string) => (v.trim() === "" ? null : Number(v));
const clean = (v: string) => v.replace(/[^0-9.]/g, "");

/** A bottom sheet on the phone, a small centred dialog on the desktop. */
export function PaperPopup({ open, onClose, label, phone, children }: { open: boolean; onClose: () => void; label: string; phone: boolean; children: React.ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (phone) {
    return (
      <Sheet open={open} onClose={onClose} label={label}>
        {children}
      </Sheet>
    );
  }
  if (!open) return null;
  // On body, so the chart canvas and the panel's stacking context cannot draw over it.
  return createPortal(
    <div className="fixed inset-0 z-[90] grid place-items-center bg-black/40" onClick={onClose}>
      <div role="dialog" aria-label={label} onClick={(e) => e.stopPropagation()} className="max-h-[calc(100dvh-24px)] w-[380px] overflow-y-auto rounded-xl border border-f-ln2 bg-f-pn p-4 text-f-tx shadow-2xl">
        {children}
      </div>
    </div>,
    document.body,
  );
}

function Row({ k, v, tone = "" }: { k: string; v: React.ReactNode; tone?: string }) {
  return (
    <div className="flex justify-between py-1 text-[13px]">
      <span className="text-f-z">{k}</span>
      <b className={`${NUM} ${tone}`}>{v}</b>
    </div>
  );
}

/** Today's round trips of one option: prices, how each ended, every charge, every fill. */
export function TradeDetails({ token, product, strike, opt }: { token: string; product: FnoPosition["product"]; strike: string; opt: "CE" | "PE" }) {
  const client = useSim()?.paper ?? PAPER_CLIENT;
  const q = useQuery({ queryKey: [...client.key, "trades", token, product], queryFn: () => client.trades(token, product), staleTime: 15_000 });
  const trips = [...(q.data?.trips ?? [])].reverse();
  const total = trips.reduce((a, t) => a + Number(t.net), 0);
  return (
    <div data-testid="trade-details">
      <b className="block text-[16px]">{optionName(strike, opt)}</b>
      <span className="text-xs text-f-z">
        {productText(product)} · today{trips.length > 1 ? ` · ${trips.length} trades` : ""}
      </span>
      {q.isPending && <p className="mt-4 text-sm text-f-z">Loading…</p>}
      {q.error && (
        <p className="mt-4 text-sm text-f-dn" role="alert">
          {q.error.message}
        </p>
      )}
      {trips.map((t, i) => (
        <Trip key={t.opened_ts} t={t} lotSize={q.data?.lot_size ?? 1} n={trips.length > 1 ? trips.length - i : null} />
      ))}
      {trips.length > 1 && <Row k="Total after charges" v={rs(total)} tone={pnlTone(total)} />}
    </div>
  );
}

function Trip({ t, lotSize, n }: { t: FnoTrip; lotSize: number; n: number | null }) {
  const [open, setOpen] = useState(false);
  const net = Number(t.net);
  const long = t.direction === "long";
  return (
    <div className="mt-3 rounded-xl border border-f-ln bg-f-pn2 p-3">
      <div className="flex items-start justify-between">
        <div>
          <b className="text-[13.5px]">
            {n !== null && `#${n} · `}
            <span className={long ? "text-f-up" : "text-f-dn"}>{long ? "Bought" : "Sold"}</span> {lotsOf(t.qty, lotSize)}
          </b>
          <span className="block text-xs text-f-z">{closedByText(t)}</span>
        </div>
        <b className={`${NUM} text-[18px] ${pnlTone(net)}`}>{rs(net)}</b>
      </div>
      <div className="mt-2 border-t border-f-ln pt-1.5">
        <Row k={`${long ? "Avg buy" : "Avg sell"} · ${hhmm(t.opened_ts)}`} v={f2(t.avg_entry)} />
        <Row k={`${long ? "Avg sell" : "Avg buy"}${t.closed_ts ? ` · ${hhmm(t.closed_ts)}` : ""}`} v={t.avg_exit === null ? "—" : f2(t.avg_exit)} />
        <Row k={t.trailed ? "Trailing SL (last)" : "Stop loss set"} v={t.stop === null ? "None" : f2(t.stop)} />
        <Row k="Target set" v={t.target === null ? "None" : f2(t.target)} />
        <Row k="P&L before charges" v={rs(Number(t.gross))} tone={pnlTone(Number(t.gross))} />
        <button type="button" onClick={() => setOpen(!open)} className="flex w-full justify-between py-1 text-[13px]" aria-expanded={open}>
          <span className="text-f-z">Charges {open ? "▴" : "▾"}</span>
          <b className={`${NUM} text-f-dn`}>{rs(-Number(t.charges))}</b>
        </button>
        {open && (
          <div className="mb-1 rounded-lg bg-f-pn px-2.5 py-1" data-testid="charges">
            {CHARGE_NAMES.map(([k, label]) => (
              <Row key={k} k={label} v={`₹${Number(t.charges_detail[k] ?? 0).toFixed(2)}`} />
            ))}
          </div>
        )}
        <Row k="Net P&L" v={rs(net)} tone={pnlTone(net)} />
      </div>
      <div className="mt-2 border-t border-f-ln pt-1.5">
        {t.fills.map((f, i) => (
          <div key={i} className={`${NUM} flex justify-between py-0.5 text-[11.5px] text-f-mu`}>
            <span>
              {hhmm(f.ts)} <span className={f.side === "buy" ? "text-f-up" : "text-f-dn"}>{f.side === "buy" ? "Buy" : "Sell"}</span> {lotsOf(f.qty, lotSize)}
              {roleLabel(f.role) && ` · ${roleLabel(f.role)}`}
            </span>
            <span>@ {f2(f.price)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

const INPUT = `${NUM} h-9 w-28 rounded-[9px] border border-f-ln2 bg-f-pn2 px-2 text-right font-semibold outline-none focus:border-f-am`;

/** Set, change or remove an open position's stop loss, target and trailing stop. Each can be
 * typed as a price, as points from the entry or as rupees for the whole position. */
export function ExitsForm({ p, ltp, paper, onDone }: { p: FnoPosition; ltp: number | null; paper: FnoPaperApi; onDone: () => void }) {
  const [stop, setStop] = useState(p.stop ?? "");
  const [target, setTarget] = useState(p.target ?? "");
  const [trail, setTrail] = useState(p.trail ?? "");
  const [stopUnit, setStopUnit] = useState<LevelUnit>("price");
  const [targetUnit, setTargetUnit] = useState<LevelUnit>("price");
  const [trailUnit, setTrailUnit] = useState<TrailUnit>("pts");
  const long = p.qty > 0;
  const qty = Math.abs(p.qty);
  const avg = Number(p.avg);
  const toPrice = (v: string, unit: LevelUnit, kind: "stop" | "target") => {
    const n = num(v);
    return n === null ? null : levelToPrice(n, unit, kind, long, avg, qty);
  };
  const s = toPrice(stop, stopUnit, "stop");
  const t = toPrice(target, targetUnit, "target");
  const trN = num(trail);
  const tr = trN === null ? null : trailPoints(trN, trailUnit, qty);
  const problem = exitsProblem(long, ltp, s, t, tr);
  const at = (lvl: number | null) => (lvl === null || !p.avg ? null : exitPnl(long ? "buy" : "sell", avg, lvl, qty));
  const save = (body: { stop: string | null; target: string | null; trail: string | null }) =>
    paper.exits.mutate({ token: p.token, product: p.product, ...body }, { onSuccess: onDone });
  const field = (label: string, kind: "stop" | "target", value: string, set: (v: string) => void, unit: LevelUnit, setUnit: (u: LevelUnit) => void, level: number | null) => {
    const pnl = at(level);
    const pts = level === null || !p.avg ? null : levelFromPrice(level, "pts", kind, long, avg, qty);
    return (
      <div className="flex items-start gap-3 border-b border-f-ln py-2.5">
        <span className="flex-1">
          <b className="block text-[13.5px]">{label}</b>
          <span className={`${NUM} block text-[11.5px] ${pnl === null ? "text-f-z" : pnlTone(pnl)}`}>
            {level === null ? "None" : `at ₹${f2(level)} · ${f2(pts ?? 0)} pts · ${rs(pnl ?? 0)}`}
          </span>
        </span>
        <span className="flex flex-col items-end gap-1">
          <input aria-label={label} inputMode="decimal" placeholder="None" value={value} onChange={(e) => set(clean(e.target.value))} className={INPUT} />
          <UnitSwitch
            label={`${label} in`}
            units={LEVEL_UNITS}
            value={unit}
            onChange={(u) => {
              if (level !== null) set(String(levelFromPrice(level, u, kind, long, avg, qty)));
              setUnit(u);
            }}
          />
        </span>
      </div>
    );
  };
  return (
    <div data-testid="exits-form">
      <b className="block text-[16px]">{optionName(p.strike, p.opt)}</b>
      <span className={`${NUM} text-xs text-f-z`}>
        {long ? "Bought" : "Sold"} {lotsOf(p.qty, p.lot_size)} @ {f2(p.avg)} · now {ltp === null ? "—" : ltp.toFixed(2)}
      </span>
      {p.product === "MIS" && paper.canConvert && (
        <div className="flex items-center gap-3 border-b border-f-ln py-2.5" data-testid="hold-overnight">
          <span className="flex-1">
            <b className="block text-[13.5px]">Intraday</b>
            <span className="block text-[11.5px] text-f-z">Closes by itself at 3:15 PM</span>
            {paper.convert.error && <span className="block text-[11.5px] text-f-dn">{paper.convert.error.message}</span>}
          </span>
          <button
            type="button"
            disabled={paper.convert.isPending}
            onClick={() => paper.convert.mutate(p.token)}
            className="rounded-md border border-f-ln2 px-3 py-1.5 text-xs font-bold text-f-tx hover:border-f-am hover:text-f-am disabled:opacity-50"
          >
            {paper.convert.isPending ? "…" : "Hold overnight"}
          </button>
        </div>
      )}
      {field("Stop loss", "stop", stop, setStop, stopUnit, setStopUnit, s)}
      {field("Target", "target", target, setTarget, targetUnit, setTargetUnit, t)}
      <div className="flex items-start gap-3 border-b border-f-ln py-2.5">
        <span className="flex-1">
          <b className="block text-[13.5px]">Trailing step</b>
          <span className={`${NUM} block text-[11.5px] text-f-z`}>
            {trN === null ? "How far the stop stays behind the best price" : trailUnit === "pts" ? `= ₹${f2(trailOther(trN, "pts", qty))} for the position` : `= ${f2(trailOther(trN, "rs", qty))} pts`}
          </span>
        </span>
        <span className="flex flex-col items-end gap-1">
          <input aria-label="Trailing step" inputMode="decimal" placeholder="None" value={trail} onChange={(e) => setTrail(clean(e.target.value))} className={INPUT} />
          <UnitSwitch
            label="Trailing step in"
            units={TRAIL_UNITS}
            value={trailUnit}
            onChange={(u) => {
              if (trN !== null) setTrail(String(trailOther(trN, trailUnit, qty)));
              setTrailUnit(u);
            }}
          />
        </span>
      </div>
      {(problem ?? paper.exits.error) && (
        <p className="mt-2 text-xs text-f-dn" role="alert">
          {problem ?? paper.exits.error?.message}
        </p>
      )}
      <div className="mt-3 flex gap-2">
        {(p.stop !== null || p.target !== null) && (
          <button type="button" disabled={paper.exits.isPending} onClick={() => save({ stop: null, target: null, trail: null })} className="flex-1 rounded-[11px] border border-f-ln2 py-2.5 text-[13px] font-bold text-f-mu disabled:opacity-50">
            Remove all
          </button>
        )}
        <button
          type="button"
          disabled={paper.exits.isPending || problem !== null}
          onClick={() => save({ stop: s === null ? null : s.toFixed(2), target: t === null ? null : t.toFixed(2), trail: tr === null ? null : tr.toFixed(2) })}
          className="flex-1 rounded-[11px] bg-f-am py-2.5 text-[13px] font-bold text-f-on disabled:opacity-50"
          data-testid="save-exits"
        >
          {paper.exits.isPending ? "Saving…" : "Save"}
        </button>
      </div>
    </div>
  );
}

/** Change a pending order's limit price, or send it at market now. */
export function ModifyForm({ o, ltp, paper, onDone }: { o: FnoOrder; ltp: number | null; paper: FnoPaperApi; onDone: () => void }) {
  const [price, setPrice] = useState(o.price ?? "");
  const p = num(price);
  const buy = o.side === "buy";
  const send = (to: string | null) => paper.modify.mutate({ id: o.id, price: to }, { onSuccess: onDone });
  const btn = "grid h-9 w-9 place-items-center rounded-[10px] border border-f-ln2 bg-f-pn2 text-lg";
  return (
    <div data-testid="modify-form">
      <b className="block text-[16px]">
        <span className={buy ? "text-f-up" : "text-f-dn"}>{buy ? "Buy" : "Sell"}</span> {optionName(o.strike, o.opt)}
      </b>
      <span className={`${NUM} text-xs text-f-z`}>
        {lotsOf(o.qty, o.lot_size)} · limit {f2(o.price)} · now {ltp === null ? "—" : ltp.toFixed(2)}
      </span>
      <div className="mt-3 flex items-center justify-between gap-2">
        <button type="button" aria-label="Less price" className={btn} onClick={() => setPrice(stepPrice(p ?? ltp ?? 0.05, -1).toFixed(2))}>
          −
        </button>
        <input
          aria-label="Limit price"
          inputMode="decimal"
          value={price}
          onChange={(e) => setPrice(clean(e.target.value))}
          onBlur={() => p !== null && p > 0 && setPrice(stepPrice(p, 0).toFixed(2))}
          className={`${NUM} h-11 flex-1 rounded-[10px] border border-f-ln2 bg-f-pn2 text-center text-xl font-extrabold outline-none focus:border-f-am`}
        />
        <button type="button" aria-label="More price" className={btn} onClick={() => setPrice(stepPrice(p ?? ltp ?? 0.05, 1).toFixed(2))}>
          +
        </button>
      </div>
      {paper.modify.error && (
        <p className="mt-2 text-xs text-f-dn" role="alert">
          {paper.modify.error.message}
        </p>
      )}
      <div className="mt-3 flex gap-2">
        <button type="button" disabled={paper.modify.isPending} onClick={() => send(null)} className="flex-1 rounded-[11px] border border-f-ln2 py-2.5 text-[13px] font-bold text-f-mu disabled:opacity-50">
          {buy ? "Buy" : "Sell"} at market
        </button>
        <button
          type="button"
          disabled={paper.modify.isPending || !(p !== null && p > 0)}
          onClick={() => p !== null && send(stepPrice(p, 0).toFixed(2))}
          className="flex-1 rounded-[11px] bg-f-am py-2.5 text-[13px] font-bold text-f-on disabled:opacity-50"
        >
          {paper.modify.isPending ? "Saving…" : "Update price"}
        </button>
      </div>
    </div>
  );
}
