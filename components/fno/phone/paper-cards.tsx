"use client";

import { useState } from "react";

import { ExitsForm, ModifyForm, PaperPopup, TradeDetails } from "@/components/fno/live/paper-sheets";
import { AutoTag, BoughtBy } from "@/components/fno/live/bought-by";
import { ProductTag } from "@/components/fno/live/product-tag";
import { NUM, pnlText, pnlTone } from "@/components/fno/phone/ui";
import type { FnoPaperApi } from "@/hooks/use-fno-paper";
import { f2 } from "@/lib/fno/live";
import { exitProgress, levelDistance, markPrice, openPnl, optionName, roleLabel, type FnoOrder, type FnoPosition } from "@/lib/fno/paper";

const hhmm = (ts: number) => new Date(ts * 1000).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });
const lotsText = (qty: number, size: number) => {
  const n = Math.abs(qty) / size;
  return `${n} lot${n === 1 ? "" : "s"}`;
};
const productText = (p: string) => (p === "MIS" ? "Intraday" : "Overnight");

/** An open position: P&L at the live price, stop → target bar, Exit. Tap opens its chart. */
export function PositionCard({ p, paper, onOpen }: { p: FnoPosition; paper: FnoPaperApi; onOpen: () => void }) {
  const price = markPrice(p, paper.prices);
  const pnl = openPnl(p, price) + Number(p.realized_today);
  const at = exitProgress(p, price);
  const exiting = paper.exit.isPending && paper.exit.variables?.token === p.token && paper.exit.variables.product === p.product;
  const hold = p.product === "MIS" && paper.canConvert;
  const holding = paper.convert.isPending && paper.convert.variables === p.token;
  const long = p.qty > 0;
  const [edit, setEdit] = useState(false);
  return (
    <div className="mb-2.5 rounded-2xl border border-f-ln bg-f-pn p-3.5" data-testid="position-card">
      <button type="button" onClick={onOpen} className="flex w-full items-start justify-between gap-3 text-left">
        <div className="min-w-0">
          <span className="flex items-center gap-2">
            <b className="truncate text-[15px]">{optionName(p.strike, p.opt)}</b>
            <AutoTag p={p} />
          </span>
          <span className="text-xs text-f-z">
            <span className={long ? "text-f-up" : "text-f-dn"}>{long ? "Bought" : "Sold"}</span> {lotsText(p.qty, p.lot_size)} <ProductTag product={p.product} />
          </span>
        </div>
        <div className="text-right">
          <b className={`${NUM} block text-[17px] ${pnlTone(pnl)}`}>{pnlText(pnl)}</b>
          <span className={`${NUM} text-xs text-f-z`}>
            {f2(p.avg)} → {price === null ? "—" : f2(price)}
          </span>
        </div>
      </button>
      <BoughtBy p={p} className="mt-1 text-xs" />
      {at !== null && p.stop !== null && p.target !== null && (
        <div className="mt-3">
          <div className="relative h-1.5 rounded-full bg-gradient-to-r from-f-dn via-f-ln2 to-f-up">
            <i className="absolute -top-[3px] h-3 w-3 -translate-x-1/2 rounded-full border-2 border-f-pn bg-f-tx" style={{ left: `${at * 100}%` }} />
          </div>
          <div className={`${NUM} mt-1.5 flex justify-between text-[11px] text-f-z`}>
            <span>
              {p.trail !== null ? "Trail SL" : "SL"} {f2(p.stop)} <span className="text-f-dn">{levelDistance(p, p.stop)}</span>
            </span>
            <span>
              Target {f2(p.target)} <span className="text-f-up">{levelDistance(p, p.target)}</span>
            </span>
          </div>
        </div>
      )}
      {at === null && (p.stop !== null || p.target !== null) && (
        <div className={`${NUM} mt-2 flex gap-3 text-[11px] text-f-z`}>
          {p.stop !== null && (
            <span>
              SL {f2(p.stop)} <span className="text-f-dn">{levelDistance(p, p.stop)}</span>
            </span>
          )}
          {p.target !== null && (
            <span>
              Target {f2(p.target)} <span className="text-f-up">{levelDistance(p, p.target)}</span>
            </span>
          )}
        </div>
      )}
      <div className={`mt-3 grid gap-2 whitespace-nowrap ${hold ? "grid-cols-3" : "grid-cols-2"}`}>
        {hold && (
          <button type="button" disabled={holding} onClick={() => paper.convert.mutate(p.token)} className="rounded-[11px] border border-f-ln2 py-2 text-[12.5px] font-bold text-f-mu disabled:opacity-50">
            {holding ? "…" : "Hold overnight"}
          </button>
        )}
        <button type="button" onClick={() => setEdit(true)} className="rounded-[11px] border border-f-ln2 py-2 text-[13px] font-bold text-f-mu">
          {hold ? "SL / Target" : p.stop !== null || p.target !== null ? "Edit SL / Target" : "Add SL / Target"}
        </button>
        <button
          type="button"
          disabled={exiting}
          onClick={() => paper.exit.mutate({ token: p.token, product: p.product })}
          className="rounded-[11px] border border-f-ln2 py-2 text-[13px] font-bold text-f-mu disabled:opacity-50"
        >
          {exiting ? "Exiting…" : hold ? "Exit" : "Exit at market"}
        </button>
      </div>
      <PaperPopup open={edit} onClose={() => setEdit(false)} label="Stop loss and target" phone>
        <ExitsForm p={p} ltp={price} paper={paper} onDone={() => setEdit(false)} />
      </PaperPopup>
    </div>
  );
}

/** A position closed today: what it booked; tap for prices, exits hit and charges. */
export function ClosedRow({ p }: { p: FnoPosition }) {
  const booked = Number(p.realized_today) - Number(p.charges_today);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="flex w-full items-center justify-between border-b border-f-ln py-2.5 text-left last:border-0" data-testid="closed-row">
        <div>
          <b className="block text-[13.5px]">{optionName(p.strike, p.opt)}</b>
          <span className="text-[11.5px] text-f-z">{productText(p.product)} · after charges</span>
        </div>
        <span className="flex items-center gap-2">
          <b className={`${NUM} ${pnlTone(booked)}`}>{pnlText(booked)}</b>
          <span className="text-f-z">›</span>
        </span>
      </button>
      <PaperPopup open={open} onClose={() => setOpen(false)} label="Trade details" phone>
        <TradeDetails token={p.token} product={p.product} strike={p.strike} opt={p.opt} />
      </PaperPopup>
    </>
  );
}

/** A pending order with Modify and Cancel. */
export function PendingRow({ o, paper }: { o: FnoOrder; paper: FnoPaperApi }) {
  const [edit, setEdit] = useState(false);
  const ltp = paper.prices.get(o.token) ?? null;
  return (
    <div className="mb-2 flex items-center gap-3 rounded-[14px] border border-f-ln bg-f-pn px-3.5 py-3">
      <div className="min-w-0 flex-1">
        <b className="block truncate text-[14px]">
          <span className={o.side === "buy" ? "text-f-up" : "text-f-dn"}>{o.side === "buy" ? "Buy" : "Sell"}</span> {optionName(o.strike, o.opt)}
        </b>
        <span className={`${NUM} text-xs text-f-z`}>
          {lotsText(o.qty, o.lot_size)} · Limit {f2(o.price)} · {productText(o.product)}
        </span>
      </div>
      {o.role === "ENTRY" && (
        <button type="button" onClick={() => setEdit(true)} className="rounded-[10px] border border-f-ln2 px-3 py-1.5 text-xs font-bold text-f-mu">
          Modify
        </button>
      )}
      <button type="button" onClick={() => paper.cancel.mutate(o.id)} className="rounded-[10px] border border-f-ln2 px-3 py-1.5 text-xs font-bold text-f-mu">
        Cancel
      </button>
      <PaperPopup open={edit} onClose={() => setEdit(false)} label="Modify order" phone>
        <ModifyForm o={o} ltp={ltp} paper={paper} onDone={() => setEdit(false)} />
      </PaperPopup>
    </div>
  );
}

/** Today's executed and closed orders as a timeline. */
export function OrderTimeline({ orders }: { orders: FnoOrder[] }) {
  return (
    <ol className="relative ml-1.5 border-l border-f-ln2 pl-4" data-testid="order-timeline">
      {orders.map((o) => {
        const done = o.status === "FILLED";
        const role = roleLabel(o.role);
        return (
          <li key={o.id} className="relative pb-3.5 last:pb-0">
            <i className={`absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full ${done ? (o.side === "buy" ? "bg-f-up" : "bg-f-dn") : "bg-f-ln2"}`} />
            <div className="flex items-baseline justify-between gap-2">
              <b className={`text-[13.5px] ${done ? "" : "text-f-z"}`}>
                {o.side === "buy" ? "Buy" : "Sell"} {optionName(o.strike, o.opt)}
              </b>
              <span className={`${NUM} text-[11.5px] text-f-z`}>{hhmm(o.fill_ts ?? o.placed_ts)}</span>
            </div>
            <span className={`${NUM} text-xs text-f-z`}>
              {lotsText(o.qty, o.lot_size)}
              {o.fill_price !== null && ` @ ${f2(o.fill_price)}`}
              {role && ` · ${role}`}
              {!done && ` · ${o.status === "CANCELLED" ? "Cancelled" : "Rejected"}`}
              {o.reason && !done && ` (${o.reason})`}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
