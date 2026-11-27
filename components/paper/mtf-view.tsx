"use client";

/** MTF segment: delivery shares bought with broker funding (4x), daily interest on the funded part. */

import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useState } from "react";

import { Card } from "@/components/auth/require-login";
import { changeClass } from "@/components/common/price";
import { useSearch } from "@/components/layout/search-palette";
import { useTicket } from "@/components/paper/ticket-provider";
import { MASK } from "@/components/paper/use-hide";
import { money, rupees } from "@/lib/format";
import { sumPnl } from "@/lib/paper/view";
import type { MtfPosition, Snapshot } from "@/lib/paper/types";

export function MtfView({ snap, hidden }: { snap: Snapshot; hidden: boolean }) {
  const rows = snap.mtf ?? [];
  const f = snap.funds;
  const { open } = useSearch();
  const amt = (v: string, signed = false) => (hidden ? MASK : rupees(v, signed));
  const rules = `Up to ${f.mtf_leverage}x funding (each stock: 100 ÷ its NSE margin %) · interest ${Number(f.mtf_rate).toFixed(3)}% a day on the funded part · pledge ₹20 + GST per buy`;
  if (!rows.length) {
    return (
      <Card className="mt-4 py-12 text-center">
        <p className="text-3xl">⚡</p>
        <p className="mt-3 font-medium">MTF: buy now, pay later</p>
        <p className="mx-auto mt-1 max-w-md text-sm text-zinc-500">
          Pay part of the price, the broker funds the rest. Only liquid stocks (about 730 from Nifty Total Market) qualify. {rules}. If losses eat into your margin and your free cash can&apos;t cover it, positions are sold.
        </p>
        <button type="button" onClick={open} className="mt-4 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium on-accent hover:bg-emerald-500">
          Find a stock to buy with MTF
        </button>
        <p className="mt-2 text-[11px] text-zinc-500">Then Buy → MTF in the order ticket</p>
      </Card>
    );
  }
  const value = sumPnl(rows.map((r) => r.value ?? r.invested));
  const pnl = sumPnl(rows.map((r) => r.pnl));
  const own = sumPnl(rows.map((r) => r.own));
  const funded = sumPnl(rows.map((r) => r.funded));
  const interest = sumPnl(rows.map((r) => r.interest));
  const day = sumPnl(rows.map((r) => r.day_change));
  return (
    <div className="mt-4 space-y-4">
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5">
        <p className="text-xs font-medium uppercase tracking-[0.18em] text-zinc-400">MTF positions ({rows.length})</p>
        <p className="mt-1 text-3xl font-semibold tabular-nums" aria-label="MTF value">
          {amt(value)}
        </p>
        <div className="my-4 border-t border-dashed border-zinc-700" />
        <dl className="space-y-3 text-[15px]">
          <Line label="1D returns" value={amt(day, true)} tone={hidden ? "" : changeClass(day)} />
          <Line label="Total returns (after interest)" value={amt(pnl, true)} tone={hidden ? "" : changeClass(pnl)} />
          <Line label="Your money" value={amt(own)} />
          <Line label="Funded by broker" value={amt(funded)} />
          <Line label="Interest so far" value={amt(interest)} tone="text-amber-400" />
        </dl>
      </motion.div>
      <p className="text-xs text-zinc-500">{rules}. Forced exit when losses eat the margin and free cash can&apos;t cover it.</p>
      <Card className="overflow-hidden p-0 sm:p-0">
        {rows.map((m) => (
          <MtfRow key={m.symbol} m={m} hidden={hidden} />
        ))}
      </Card>
    </div>
  );
}

function Line({ label, value, tone = "" }: { label: string; value: string; tone?: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-zinc-400">{label}</dt>
      <dd className={`tabular-nums ${tone}`}>{value}</dd>
    </div>
  );
}

function MtfRow({ m, hidden }: { m: MtfPosition; hidden: boolean }) {
  const [open, setOpen] = useState(false);
  const ticket = useTicket();
  const amt = (v: string, signed = false) => (hidden ? MASK : rupees(v, signed));
  return (
    <div className="border-b border-zinc-800/80 last:border-0">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="grid w-full grid-cols-[1fr_auto] items-center gap-3 px-4 py-4 text-left hover:bg-zinc-900/50">
        <span className="min-w-0">
          <span className="flex items-center gap-2">
            <span className="truncate text-[15px] font-medium">{m.name || m.symbol}</span>
            <span className="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-400">MTF</span>
          </span>
          <span className="text-sm text-zinc-500">
            {m.qty} share{m.qty === 1 ? "" : "s"} · avg {money(m.avg)} · {m.days} day{m.days === 1 ? "" : "s"}
          </span>
        </span>
        <span className="text-right">
          <span className={`block text-[15px] font-medium tabular-nums ${hidden ? "" : changeClass(m.pnl)}`}>{amt(m.value ?? m.invested)}</span>
          <span className={`text-sm tabular-nums ${hidden ? "text-zinc-500" : changeClass(m.pnl)}`}>
            {amt(m.pnl, true)} ({Number(m.pnl_pct) >= 0 ? "+" : ""}
            {m.pnl_pct}%)
          </span>
        </span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 px-4 pb-3 text-sm sm:grid-cols-4">
              <Info label="Your money" value={amt(m.own)} />
              <Info label="Funded" value={amt(m.funded)} />
              <Info label="Interest so far" value={amt(m.interest)} />
              <Info label="LTP" value={m.ltp ? money(m.ltp) : "—"} />
              <Info label="Leverage" value={`${Number(m.leverage).toFixed(2).replace(/\.00$/, "")}x`} />
            </div>
            <div className="flex justify-end gap-2 px-4 pb-4">
              <Link href={`/stock/${m.symbol}`} className="rounded-lg border border-zinc-700 px-3 py-1.5 text-sm hover:bg-zinc-800">
                Chart
              </Link>
              <button type="button" onClick={() => ticket.open({ symbol: m.symbol, side: "buy", product: "MTF", name: m.name })} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-medium on-accent hover:bg-emerald-500">
                Buy more
              </button>
              <button type="button" onClick={() => ticket.open({ symbol: m.symbol, side: "sell", product: "MTF", qty: m.qty, name: m.name })} className="rounded-lg bg-red-600 px-3 py-1.5 text-sm font-medium on-accent hover:bg-red-500">
                Sell
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <p>
      <span className="block text-[11px] text-zinc-500">{label}</span>
      <span className="tabular-nums">{value}</span>
    </p>
  );
}
