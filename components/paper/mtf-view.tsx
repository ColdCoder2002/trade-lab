"use client";

/** MTF segment: delivery shares bought with broker funding. Desktop: a table with who paid for
 * what and the interest; phone: a summary card and a list. */

import Link from "next/link";
import { useState } from "react";

import { useDesktop } from "@/hooks/use-desktop";
import { btn, btnSolid, card, pctText, Sheet, tone } from "@/components/paper/ink";
import { PriceChart } from "@/components/paper/holdings";
import { EmptyState } from "@/components/paper/sections";
import { useTicket } from "@/components/paper/ticket-provider";
import { MASK } from "@/components/paper/use-hide";
import { money, rupees } from "@/lib/format";
import { levText, share, sumPnl } from "@/lib/paper/view";
import type { MtfPosition, Snapshot } from "@/lib/paper/types";

const COLS = "grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1.5fr)_minmax(0,.8fr)_minmax(0,1.2fr)] items-center gap-3";

function Split({ own, funded, tall }: { own: string; funded: string; tall?: boolean }) {
  const you = Number(share(own, String(Number(own) + Number(funded))));
  return (
    <span className={`flex gap-0.5 overflow-hidden rounded ${tall ? "h-7" : "h-2"}`} aria-hidden>
      <span className="grid place-items-center bg-ink-text text-xs font-bold text-ink-on" style={{ width: `${you}%` }}>
        {tall ? "You" : ""}
      </span>
      <span className="grid place-items-center bg-[repeating-linear-gradient(135deg,var(--ink-bar)_0_5px,var(--ink-soft)_5px_10px)] text-xs" style={{ width: `${100 - you}%` }}>
        {tall ? `Broker ${(100 - you).toFixed(0)}%` : ""}
      </span>
    </span>
  );
}

export function MtfView({ snap, hidden }: { snap: Snapshot; hidden: boolean }) {
  const desktop = useDesktop();
  const ticket = useTicket();
  const [sel, setSel] = useState<string | null>(null);
  const rows = snap.mtf ?? [];
  if (!rows.length) return <EmptyState title="No MTF positions" text="Buy, then pick MTF in the order ticket." />;
  const amt = (v: string, signed = false) => (hidden ? MASK : rupees(v, signed));
  const value = sumPnl(rows.map((r) => r.value ?? r.invested));
  const pnl = sumPnl(rows.map((r) => r.pnl));
  const own = sumPnl(rows.map((r) => r.own));
  const funded = sumPnl(rows.map((r) => r.funded));
  const interest = sumPnl(rows.map((r) => r.interest));
  const day = sumPnl(rows.map((r) => r.day_change));
  const perDay = ((Number(funded) * Number(snap.funds.mtf_rate)) / 100).toFixed(2);
  const buy = (m: MtfPosition) => ticket.open({ symbol: m.symbol, side: "buy", product: "MTF", name: m.name });
  const sell = (m: MtfPosition) => ticket.open({ symbol: m.symbol, side: "sell", product: "MTF", qty: m.qty, name: m.name });

  if (!desktop) {
    const s = rows.find((m) => m.symbol === sel) ?? null;
    return (
      <div className="space-y-3">
        <section aria-label="MTF summary" className={`${card} p-4`}>
          <div className="flex items-baseline justify-between">
            <span className="text-xs text-ink-muted">MTF · {rows.length} positions</span>
            <span className={`font-num text-xs ${tone(day)}`}>1D {amt(day, true)}</span>
          </div>
          <p aria-label="MTF value" className="font-num text-2xl font-semibold">
            {amt(value)}
          </p>
          <div className="mt-3">
            <Split own={own} funded={funded} tall />
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2">
            <Mini k="Your money" v={amt(own)} />
            <Mini k="Funded" v={amt(funded)} />
            <Mini k="Interest" v={amt(interest)} cls="text-ink-warn" />
          </div>
          <p className="mt-3 flex justify-between text-[13px]">
            <span className="text-ink-muted">After interest</span>
            <span className={`font-num font-semibold ${hidden ? "" : tone(pnl)}`}>{amt(pnl, true)}</span>
          </p>
        </section>
        <div className={`${card} overflow-hidden`}>
          {rows.map((m) => (
            <button key={m.symbol} type="button" onClick={() => setSel(m.symbol)} className="grid min-h-[60px] w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-2.5 border-b border-ink-soft px-3 py-3 text-left last:border-b-0">
              <span className="min-w-0">
                <span className="block font-semibold">{m.symbol}</span>
                <span className="block font-num text-xs text-ink-muted">
                  {m.qty} × {money(m.avg)} · interest {amt(m.interest)}
                </span>
              </span>
              <span className="text-right">
                <span className="block font-num font-semibold">{amt(m.value ?? m.invested)}</span>
                <span className={`block font-num text-xs ${tone(m.pnl)}`}>{amt(m.pnl, true)}</span>
              </span>
            </button>
          ))}
        </div>
        <Sheet open={!!s} onClose={() => setSel(null)} label="MTF position">
          {s && (
            <div>
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-lg font-bold">{s.name || s.symbol}</p>
                  <p className="text-xs text-ink-muted">
                    MTF {levText(s.leverage)} · day {s.days}
                  </p>
                </div>
                <p className={`font-num text-lg font-semibold ${tone(s.pnl)}`}>{amt(s.pnl, true)}</p>
              </div>
              <PriceChart symbol={s.symbol} avg={s.avg} up={Number(s.pnl) >= 0} />
              <div className="mt-4">
                <Split own={s.own} funded={s.funded} tall />
              </div>
              <dl className="mt-4 grid grid-cols-3 gap-3 rounded-lg border border-ink-line p-3">
                <Mini k="Qty × Avg" v={`${s.qty} × ${money(s.avg)}`} />
                <Mini k="LTP" v={s.ltp ? money(s.ltp) : "—"} />
                <Mini k="Value" v={amt(s.value ?? s.invested)} />
                <Mini k="Your money" v={amt(s.own)} />
                <Mini k="Funded" v={amt(s.funded)} />
                <Mini k="Interest" v={amt(s.interest)} cls="text-ink-warn" />
              </dl>
              <div className="mt-4 grid grid-cols-2 gap-2">
                <button type="button" onClick={() => sell(s)} className={`${btn} min-h-12`}>
                  Sell
                </button>
                <button type="button" onClick={() => buy(s)} className={`${btnSolid} min-h-12`}>
                  Buy more
                </button>
              </div>
              <Link href={`/stock/${s.symbol}`} className="mt-3 block text-center text-[13px] text-ink-dim">
                Open full chart ›
              </Link>
            </div>
          )}
        </Sheet>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_300px] items-start gap-[18px]">
      <section aria-label="MTF positions" className={`${card} overflow-hidden`}>
        <div className="flex items-baseline gap-2.5 border-b border-ink-line px-4 py-3">
          <span className="font-semibold">{rows.length} MTF positions</span>
          <span aria-label="MTF value" className="font-num text-sm text-ink-muted">
            {amt(value)}
          </span>
        </div>
        <div className={`${COLS} border-b border-ink-soft px-4 py-2 text-[11.5px] tracking-[0.03em] text-ink-faint`}>
          <span>STOCK</span>
          <span className="text-right">VALUE</span>
          <span>YOU / BROKER</span>
          <span className="text-right">INTEREST</span>
          <span className="text-right">P&amp;L</span>
        </div>
        {rows.map((m) => (
          <div key={m.symbol} className={`${COLS} group border-b border-ink-soft px-4 py-3.5 hover:bg-ink-raised`}>
            <span className="min-w-0">
              <Link href={`/stock/${m.symbol}`} className="block truncate font-semibold hover:underline">
                {m.symbol}
              </Link>
              <span className="block font-num text-xs text-ink-muted">
                {m.qty} × {money(m.avg)} · day {m.days} · {levText(m.leverage)}
              </span>
            </span>
            <span className="text-right">
              <span className="block font-num">{amt(m.value ?? m.invested)}</span>
              <span className="block font-num text-xs text-ink-faint">LTP {m.ltp ? money(m.ltp) : "—"}</span>
            </span>
            <span>
              <Split own={m.own} funded={m.funded} />
              <span className="mt-1 block font-num text-[11.5px] text-ink-muted">
                {amt(m.own)} / {amt(m.funded)}
              </span>
            </span>
            <span className="text-right font-num text-ink-warn">{amt(m.interest)}</span>
            <span className="text-right">
              <span className={`block font-num font-semibold ${hidden ? "" : tone(m.pnl)}`}>{amt(m.pnl, true)}</span>
              <span className="flex items-center justify-end gap-2">
                <span className={`font-num text-xs ${tone(m.day_change)}`}>1D {amt(m.day_change, true)}</span>
                <span className="hidden gap-1 group-hover:flex">
                  <button type="button" onClick={() => buy(m)} className={`${btnSolid} min-h-7 px-2 text-xs`}>
                    Buy
                  </button>
                  <button type="button" onClick={() => sell(m)} className={`${btn} min-h-7 px-2 text-xs`}>
                    Sell
                  </button>
                </span>
              </span>
            </span>
          </div>
        ))}
        <div className={`${COLS} bg-ink-raised px-4 py-3.5 font-semibold`}>
          <span>Total</span>
          <span className="text-right font-num">{amt(value)}</span>
          <span className="font-num text-[13px] font-medium text-ink-muted">
            {amt(own)} / {amt(funded)}
          </span>
          <span className="text-right font-num text-ink-warn">{amt(interest)}</span>
          <span className={`text-right font-num ${hidden ? "" : tone(pnl)}`}>{amt(pnl, true)}</span>
        </div>
      </section>
      <aside className="flex flex-col gap-3.5">
        <div className={`${card} p-4`}>
          <p className="text-xs text-ink-muted">Who paid for it</p>
          <div className="mt-2.5">
            <Split own={own} funded={funded} tall />
          </div>
          <dl className="mt-3.5 grid grid-cols-[1fr_auto] gap-x-3 gap-y-2 text-[13px]">
            <dt className="text-ink-muted">Your money</dt>
            <dd className="text-right font-num">{amt(own)}</dd>
            <dt className="text-ink-muted">Funded by broker</dt>
            <dd className="text-right font-num">{amt(funded)}</dd>
            <dt className="text-ink-muted">1D returns</dt>
            <dd className={`text-right font-num ${hidden ? "" : tone(day)}`}>{amt(day, true)}</dd>
          </dl>
        </div>
        <div className="rounded-[10px] border border-ink-warn/30 bg-ink-warn/5 p-4">
          <div className="flex justify-between text-xs text-ink-warn">
            <span>Interest so far</span>
            <span className="font-num">{amt(interest)}</span>
          </div>
          <div className="mt-2.5 flex justify-between text-[13px]">
            <span className="text-ink-muted">Per day now</span>
            <span className="font-num text-ink-warn">{amt(perDay)}</span>
          </div>
          <div className="mt-1.5 flex justify-between text-[13px]">
            <span className="text-ink-muted">If held 30 days</span>
            <span className="font-num text-ink-warn">≈ {amt((Number(perDay) * 30).toFixed(2))}</span>
          </div>
          <p className="mt-2.5 font-num text-xs text-ink-faint">{Number(snap.funds.mtf_rate).toFixed(3)}% a day on the funded part</p>
        </div>
        <p className="text-xs text-ink-faint">
          Total after interest <span className={`font-num ${tone(pnl)}`}>{amt(pnl, true)}</span> · {pctText(share(pnl, own))} on your money
        </p>
      </aside>
    </div>
  );
}

function Mini({ k, v, cls = "" }: { k: string; v: string; cls?: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] text-ink-muted">{k}</p>
      <p className={`truncate font-num text-[13px] ${cls}`}>{v}</p>
    </div>
  );
}
