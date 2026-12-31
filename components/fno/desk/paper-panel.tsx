"use client";

import { useState } from "react";

import { ExitsForm, ModifyForm, PaperPopup, TradeDetails } from "@/components/fno/live/paper-sheets";
import { AutoTag, BoughtBy } from "@/components/fno/live/bought-by";
import { ProductTag } from "@/components/fno/live/product-tag";
import type { FnoPaperApi } from "@/hooks/use-fno-paper";
import { f2 } from "@/lib/fno/live";
import { doneOrders, levelDistance, markPrice, openPnl, openTotal, optionName, pendingOrders, roleLabel, type FnoOrder, type FnoPosition } from "@/lib/fno/paper";

const NUM = "font-fmono tabular-nums";
const inr = (v: number) => `${v < 0 ? "−" : v > 0 ? "+" : ""}₹${Math.abs(v).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const tone = (v: number) => (v > 0 ? "text-f-up" : v < 0 ? "text-f-dn" : "text-f-mu");
const hhmm = (ts: number) => new Date(ts * 1000).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });
const product = (p: string) => (p === "MIS" ? "Intraday" : "Overnight");

/** Today's paper positions and orders next to the chain (desktop). Hidden until there is one.
 * Folds to its tab row; takes the whole column when the chain is folded (`full`). */
export function PaperPanel({
  paper,
  onOpen,
  open: shown = true,
  onToggle,
  full = false,
}: {
  paper: FnoPaperApi;
  onOpen: (p: FnoPosition) => void;
  open?: boolean;
  onToggle?: () => void;
  full?: boolean;
}) {
  const [tab, setTab] = useState<"positions" | "orders">("positions");
  const data = paper.paper;
  const positions = data?.positions ?? [];
  const pending = pendingOrders(data);
  const done = doneOrders(data);
  if (!positions.length && !pending.length && !done.length) return null;
  const open = positions.filter((p) => p.qty !== 0).length;
  const total = openTotal(data, paper.prices);
  const failed = paper.exit.error ?? paper.cancel.error ?? paper.convert.error;

  return (
    <section
      className={`flex min-h-0 flex-col border-t border-f-ln bg-f-pn ${shown && full ? "flex-1" : "max-h-[38%] flex-none"}`}
      aria-label="Paper positions and orders"
      data-testid="paper-panel"
    >
      <div className="flex flex-none items-center gap-2 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[.06em]" role="tablist">
        {onToggle && (
          <button type="button" aria-expanded={shown} aria-label={shown ? "Fold positions and orders" : "Show positions and orders"} onClick={onToggle} className="text-f-mu hover:text-f-tx">
            <span className={`inline-block transition-transform ${shown ? "rotate-90" : ""}`}>›</span>
          </button>
        )}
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
            onClick={() => {
              setTab(k);
              if (!shown) onToggle?.();
            }}
            className={`rounded px-1.5 py-0.5 uppercase ${tab === k ? "bg-f-pn2 text-f-tx" : "text-f-mu hover:text-f-tx"}`}
          >
            {label}
          </button>
        ))}
        {open > 0 && <b className={`${NUM} ml-auto normal-case tracking-normal ${tone(total)}`} title="Open P&L of open positions">{inr(total)}</b>}
      </div>
      {failed && (
        <p className="px-3 pt-1 text-[11px] text-f-dn" role="alert">
          {failed.message}
        </p>
      )}
      {shown && (
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-1.5">
          {tab === "positions"
            ? positions.map((p) => <PositionRow key={`${p.token}-${p.product}`} p={p} paper={paper} onOpen={() => onOpen(p)} />)
            : [...pending, ...done].map((o) => <OrderRow key={o.id} o={o} paper={paper} />)}
        </div>
      )}
    </section>
  );
}

function PositionRow({ p, paper, onOpen }: { p: FnoPosition; paper: FnoPaperApi; onOpen: () => void }) {
  const price = markPrice(p, paper.prices);
  const live = p.qty ? openPnl(p, price) : 0;
  const pnl = live + Number(p.realized_today);
  const lots = Math.abs(p.qty) / p.lot_size;
  const exiting = paper.exit.isPending && paper.exit.variables?.token === p.token && paper.exit.variables.product === p.product;
  const holding = paper.convert.isPending && paper.convert.variables === p.token;
  const [sheet, setSheet] = useState<"exits" | "details" | null>(null);
  const small = "rounded-md border border-f-ln2 px-2 py-0.5 font-bold text-f-mu hover:text-f-tx";
  return (
    <div className={`border-b border-f-ln py-1.5 text-xs last:border-0 ${p.qty ? "" : "opacity-70"}`} data-testid="position-row">
      <button type="button" onClick={onOpen} className="flex w-full items-center gap-1.5 whitespace-nowrap text-left" title="Open its chart">
        <b className="truncate text-[12.5px]">{optionName(p.strike, p.opt)}</b>
        <b className={p.qty > 0 ? "text-f-up" : p.qty < 0 ? "text-f-dn" : "text-f-z"}>{p.qty ? `${p.qty > 0 ? "+" : "−"}${lots} lot${lots === 1 ? "" : "s"}` : "closed"}</b>
        {p.qty !== 0 && <ProductTag product={p.product} />}
        <AutoTag p={p} />
        <b className={`${NUM} ml-auto ${tone(pnl)}`}>{inr(pnl)}</b>
      </button>
      <BoughtBy p={p} className="text-[11px]" />
      <div className="mt-1 flex items-center gap-1.5 whitespace-nowrap">
        <span className={`${NUM} min-w-0 flex-1 truncate text-[11px] text-f-z`}>
          {p.qty === 0 ? product(p.product) : p.avg !== null && `${f2(p.avg)} → ${price === null ? "—" : f2(price)}`}
        </span>
        {p.qty !== 0 && p.product === "MIS" && paper.canConvert && (
          <button type="button" disabled={holding} onClick={() => paper.convert.mutate(p.token)} className={`${small} disabled:opacity-50`}>
            {holding ? "…" : "Hold overnight"}
          </button>
        )}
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
      </div>
      {p.qty !== 0 && (p.stop !== null || p.target !== null) && (
        <span className={`${NUM} block truncate text-[10.5px] text-f-z`}>
          {p.stop !== null && (
            <>
              {p.trail !== null ? "Trail SL" : "SL"} {f2(p.stop)} <span className="text-f-dn">({levelDistance(p, p.stop)})</span>
            </>
          )}
          {p.stop !== null && p.target !== null && " · "}
          {p.target !== null && (
            <>
              T {f2(p.target)} <span className="text-f-up">({levelDistance(p, p.target)})</span>
            </>
          )}
        </span>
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
