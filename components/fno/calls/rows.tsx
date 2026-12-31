"use client";

import { useState } from "react";

import { AutoNote, Dots, hm, Pnl, price, rupees, StatusText, Strategies, StrategyList, Tags } from "@/components/fno/calls/bits";
import { type CallItem, moneyUsed, pnlOf } from "@/lib/fno/calls";

const COLS = "grid-cols-[36px_154px_minmax(100px,1fr)_70px_114px_94px] gap-3";
const WIDE = "hidden @min-[640px]:grid"; // the table; narrower panels and phones get the short row
const SHORT = "flex @min-[640px]:hidden";

export function TableHead() {
  return (
    <div className={`${WIDE} ${COLS} border-b border-f-ln px-2 pb-1.5 text-xs text-f-z [&>:nth-child(n+4)]:text-right`} aria-hidden>
      <span>Time</span>
      <span>Option</span>
      <span>Strategies</span>
      <span className="whitespace-nowrap">Money used</span>
      <span>Entry → exit</span>
      <span>P&amp;L</span>
    </div>
  );
}

/** One finished call. With `table` it is a table row where there is room for one. */
export function Row({ i, lots, table = false }: { i: CallItem; lots: number; table?: boolean }) {
  const [open, setOpen] = useState(false);
  const pnl = (
    <>
      <b className="block text-[15px] font-semibold leading-snug">
        <Pnl v={pnlOf(i, lots)} />
      </b>
      <span className="block text-xs">
        <StatusText i={i} />
      </span>
    </>
  );
  const side = <span className="rounded border border-f-ln2 px-1 text-[11px] font-semibold text-f-mu">{i.side}</span>;
  return (
    <article className="border-t border-f-ln first:border-t-0" data-testid={i.key}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="block w-full rounded-lg py-2.5 text-left tabular-nums hover:bg-f-pn2">
        {table && (
          <span className={`${WIDE} ${COLS} items-center px-2 text-[13px] [&>:nth-child(n+4)]:text-right`}>
            <span className="text-f-z">{hm(i.ts)}</span>
            <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
              <span className="flex w-full items-center gap-2">
                <b className="whitespace-nowrap font-semibold">{i.name}</b>
                {side}
              </span>
              <Tags i={i} />
            </span>
            <Strategies i={i} wrap />
            <span>{i.entry === null ? "—" : rupees(moneyUsed(i, lots))}</span>
            <span className="whitespace-nowrap text-f-mu">
              {price(i.entry)} → {price(i.exitPrice)}
            </span>
            <span>{pnl}</span>
          </span>
        )}
        <span className={`${table ? SHORT : "flex"} items-center gap-3`}>
          <span className="grid size-9 flex-none place-items-center rounded-[10px] bg-f-ln/70 text-xs font-bold text-f-mu">{i.side}</span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2">
              <b className="whitespace-nowrap text-sm font-semibold">{i.name}</b>
              <Dots i={i} />
              <Tags i={i} />
            </span>
            <span className="block whitespace-nowrap text-xs text-f-mu">
              {hm(i.ts)}
              {i.entry !== null && ` · ${rupees(moneyUsed(i, lots))} used`}
            </span>
          </span>
          <span className="flex-none text-right">{pnl}</span>
        </span>
      </button>
      {open && <Detail i={i} lots={lots} table={table} />}
    </article>
  );
}

function Detail({ i, lots, table }: { i: CallItem; lots: number; table: boolean }) {
  const at = (p: number | null) => (p === null || i.entry === null ? null : (p - i.entry) * lots * i.lotSize);
  const t = i.trade;
  const facts: [string, string, number | null][] = [
    ["Entry", price(i.entry), null],
    ["Exit", price(i.exitPrice), null],
    ["Stop loss", price(i.stop), at(i.stop)],
    ["Target", price(i.target), at(i.target)],
  ];
  if (t) facts.push([`Your trade · ${t.qty / i.lotSize} lots`, t.exit === null ? `${price(Number(t.price))}, still open` : `${price(Number(t.price))} → ${price(Number(t.exit))}`, t.exit === null ? null : (Number(t.exit) - Number(t.price)) * t.qty]);
  return (
    <div className={`pb-3.5 pl-12 pt-1 ${table ? "@min-[640px]:pl-14" : ""}`} data-testid="call-detail">
      <dl className={`mb-3 grid grid-cols-2 gap-x-4 gap-y-2.5 text-[13px] tabular-nums ${table ? "@min-[640px]:flex @min-[640px]:flex-wrap @min-[640px]:gap-x-8" : ""}`}>
        {facts.map(([k, v, m]) => (
          <div key={k} className={k.startsWith("Your") ? "col-span-2" : ""}>
            <dt className="text-xs text-f-z">{k}</dt>
            <dd className="font-semibold">
              {v} {m !== null && <Pnl v={m} />}
            </dd>
          </div>
        ))}
      </dl>
      <StrategyList i={i} />
      <AutoNote i={i} />
    </div>
  );
}
