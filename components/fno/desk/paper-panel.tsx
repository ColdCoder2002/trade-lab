"use client";

import { useState } from "react";

import { ExitsForm, ModifyForm, PaperPopup, TradeDetails } from "@/components/fno/live/paper-sheets";
import type { FnoPaperApi } from "@/hooks/use-fno-paper";
import { f2 } from "@/lib/fno/live";
import { doneOrders, markPrice, openPnl, optionName, pendingOrders, roleLabel, type FnoOrder, type FnoPosition } from "@/lib/fno/paper";

const NUM = "font-fmono tabular-nums";
const inr = (v: number) => `${v < 0 ? "−" : v > 0 ? "+" : ""}₹${Math.abs(v).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const tone = (v: number) => (v > 0 ? "text-f-up" : v < 0 ? "text-f-dn" : "text-f-mu");
const hhmm = (ts: number) => new Date(ts * 1000).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });
const product = (p: string) => (p === "MIS" ? "Intraday" : "Overnight");

/** Today's paper positions and orders next to the chain (desktop). Hidden until there is one. */
export function PaperPanel({ paper, onOpen }: { paper: FnoPaperApi; onOpen: (p: FnoPosition) => void }) {
  const [tab, setTab] = useState<"positions" | "orders">("positions");
  const data = paper.paper;
  const positions = data?.positions ?? [];
  const pending = pendingOrders(data);
  const done = doneOrders(data);
  if (!positions.length && !pending.length && !done.length) return null;
  const open = positions.filter((p) => p.qty !== 0).length;
  const failed = paper.exit.error ?? paper.cancel.error;

  return (
    <section className="flex max-h-[38%] min-h-0 flex-none flex-col border-t border-f-ln bg-f-pn" aria-label="Paper positions and orders" data-testid="paper-panel">
      <div className="flex flex-none gap-1 px-3 pt-2" role="tablist">
        {(
          [
            ["positions", `Positions ${open}`],
            ["orders", `Orders ${pending.length}`],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={`rounded-md px-2.5 py-1 text-xs font-bold ${tab === k ? "bg-f-pn2 text-f-tx" : "text-f-mu hover:text-f-tx"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {failed && (
        <p className="px-3 pt-1 text-[11px] text-f-dn" role="alert">
          {failed.message}
        </p>
      )}
      <div className="fno-noscroll min-h-0 flex-1 overflow-y-auto px-3 py-1.5">
        {tab === "positions"
          ? positions.map((p) => <PositionRow key={`${p.token}-${p.product}`} p={p} paper={paper} onOpen={() => onOpen(p)} />)
          : [...pending, ...done].map((o) => <OrderRow key={o.id} o={o} paper={paper} />)}
      </div>
    </section>
  );
}

function PositionRow({ p, paper, onOpen }: { p: FnoPosition; paper: FnoPaperApi; onOpen: () => void }) {
  const price = markPrice(p, paper.prices);
  const live = p.qty ? openPnl(p, price) : 0;
  const pnl = live + Number(p.realized_today);
  const lots = Math.abs(p.qty) / p.lot_size;
  const exiting = paper.exit.isPending && paper.exit.variables?.token === p.token;
  const [sheet, setSheet] = useState<"exits" | "details" | null>(null);
  const small = "rounded-md border border-f-ln2 px-2 py-0.5 font-bold text-f-mu hover:text-f-tx";
  return (
    <div className={`flex items-center gap-2 border-b border-f-ln py-1.5 text-xs last:border-0 ${p.qty ? "" : "opacity-70"}`}>
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left" title="Open its chart">
        <b className="block truncate text-[12.5px]">
          {optionName(p.strike, p.opt)}{" "}
          <span className={p.qty > 0 ? "text-f-up" : p.qty < 0 ? "text-f-dn" : "text-f-z"}>{p.qty ? `${p.qty > 0 ? "+" : "−"}${lots} lot${lots === 1 ? "" : "s"}` : "closed"}</span>
        </b>
        <span className={`${NUM} text-[11px] text-f-z`}>
          {product(p.product)}
          {p.qty !== 0 && p.avg !== null && ` · ${f2(p.avg)} → ${price === null ? "—" : f2(price)}`}
          {p.stop !== null && ` · SL ${f2(p.stop)}`}
          {p.target !== null && ` · T ${f2(p.target)}`}
        </span>
      </button>
      <b className={`${NUM} ${tone(pnl)}`}>{inr(pnl)}</b>
      {p.qty !== 0 ? (
        <button type="button" onClick={() => setSheet("exits")} className={small} title="Stop loss / target">
          SL/T
        </button>
      ) : (
        <button type="button" onClick={() => setSheet("details")} className={small}>
          Details
        </button>
      )}
      {p.qty !== 0 && (
        <button
          type="button"
          disabled={exiting}
          onClick={() => paper.exit.mutate({ token: p.token, product: p.product })}
          className="rounded-md border border-f-ln2 px-2 py-0.5 font-bold text-f-mu hover:border-f-dn hover:text-f-dn disabled:opacity-50"
        >
          {exiting ? "…" : "Exit"}
        </button>
      )}
      <PaperPopup open={sheet !== null} onClose={() => setSheet(null)} label={sheet === "exits" ? "Stop loss and target" : "Trade details"} phone={false}>
        {sheet === "exits" ? <ExitsForm p={p} ltp={price} paper={paper} onDone={() => setSheet(null)} /> : <TradeDetails token={p.token} product={p.product} strike={p.strike} opt={p.opt} />}
      </PaperPopup>
    </div>
  );
}

function OrderRow({ o, paper }: { o: FnoOrder; paper: FnoPaperApi }) {
  const pending = o.status === "OPEN" || o.status === "TRIGGERED";
  const role = roleLabel(o.role);
  const lots = o.qty / o.lot_size;
  const at = o.fill_price ?? o.price ?? o.trigger;
  const [edit, setEdit] = useState(false);
  return (
    <div className="flex items-center gap-2 border-b border-f-ln py-1.5 text-xs last:border-0">
      <span className={`${NUM} w-10 flex-none text-[11px] text-f-z`}>{hhmm(o.fill_ts ?? o.placed_ts)}</span>
      <div className="min-w-0 flex-1">
        <b className="block truncate text-[12.5px]">
          <span className={o.side === "buy" ? "text-f-up" : "text-f-dn"}>{o.side === "buy" ? "Buy" : "Sell"}</span> {optionName(o.strike, o.opt)}
        </b>
        <span className={`${NUM} text-[11px] text-f-z`}>
          {lots} lot{lots === 1 ? "" : "s"}
          {at !== null && ` @ ${f2(at)}`}
          {role && ` · ${role}`}
          {o.kind === "LIMIT" && pending && " · Limit"}
          {o.reason && ` · ${o.reason}`}
        </span>
      </div>
      {pending ? (
        <>
          {o.role === "ENTRY" && (
            <button type="button" onClick={() => setEdit(true)} className="rounded-md border border-f-ln2 px-2 py-0.5 font-bold text-f-mu hover:text-f-tx">
              Modify
            </button>
          )}
          <button
            type="button"
            onClick={() => paper.cancel.mutate(o.id)}
            className="rounded-md border border-f-ln2 px-2 py-0.5 font-bold text-f-mu hover:text-f-tx"
          >
            Cancel
          </button>
          <PaperPopup open={edit} onClose={() => setEdit(false)} label="Modify order" phone={false}>
            <ModifyForm o={o} ltp={paper.prices.get(o.token) ?? null} paper={paper} onDone={() => setEdit(false)} />
          </PaperPopup>
        </>
      ) : (
        <span className={`text-[11px] font-bold ${o.status === "FILLED" ? "text-f-tx" : "text-f-z"}`}>{o.status === "FILLED" ? "Done" : o.status === "CANCELLED" ? "Cancelled" : "Rejected"}</span>
      )}
    </div>
  );
}
