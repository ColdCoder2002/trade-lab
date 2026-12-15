"use client";

import Link from "next/link";

import { money, Panel, tone } from "@/components/fno/book/shell";
import { useFnoPaper } from "@/hooks/use-fno-paper";
import { capitalPct, capitalUsed } from "@/lib/fno/book";
import type { ChainRow } from "@/lib/fno/live";
import { exitProgress, markPrice, openPnl, openPositions, optionName, pendingOrders, type FnoPosition } from "@/lib/fno/paper";

const NO_ROWS: ChainRow[] = [];

type Row = { p: FnoPosition; ltp: number | null; pnl: number; used: number; pct: number };

/** Open F&O paper positions with live P&L and the capital each one holds.
 * PC: one capital bar + rows; phone: a card per position. */
export function OpenNow({ capital, desktop }: { capital: string; desktop: boolean }) {
  const { paper, prices } = useFnoPaper(NO_ROWS, true);
  if (!paper) return null;
  const rows: Row[] = openPositions(paper).map((p) => {
    const ltp = markPrice(p, prices);
    const used = capitalUsed(p.avg, p.qty);
    return { p, ltp, pnl: openPnl(p, ltp), used, pct: capitalPct(used, capital) };
  });
  const pending = pendingOrders(paper).filter((o) => o.role === "ENTRY");
  const held = Number(paper.wallet.blocked);
  const used = rows.reduce((n, r) => n + r.used, 0);
  const pnl = rows.reduce((n, r) => n + r.pnl, 0);
  return (
    <Panel
      title="Open now"
      right={
        rows.length > 0 && (
          <span className="text-[11px] text-f-z">
            P&L <b className={`font-fmono ${tone(pnl)}`}>{money(pnl, true)}</b> · Capital{" "}
            <b className="font-fmono text-f-tx">{money(used)}</b> ({capitalPct(used, capital)}%)
          </span>
        )
      }
    >
      <div data-testid="fno-open-now">
        {rows.length === 0 ? (
          <p className="text-sm text-f-z">No open positions.</p>
        ) : desktop ? (
          <Bar rows={rows} held={held} capital={capital} />
        ) : (
          <div className="flex flex-col gap-2">
            {rows.map((r) => (
              <Card key={`${r.p.token}${r.p.product}`} r={r} />
            ))}
          </div>
        )}
        {pending.length > 0 && (
          <p className="mt-2.5 text-[11px] text-f-z">
            {pending.length} pending order{pending.length === 1 ? "" : "s"} hold{pending.length === 1 ? "s" : ""}{" "}
            <b className="font-fmono text-f-mu">{money(held)}</b> ·{" "}
            <Link href="/fno" className="underline hover:text-f-tx">
              Open on Live
            </Link>
          </p>
        )}
      </div>
    </Panel>
  );
}

const lotsText = (p: FnoPosition) => {
  const lots = Math.abs(p.qty) / p.lot_size;
  return `${p.qty < 0 ? "−" : "+"}${lots} lot${lots === 1 ? "" : "s"}`;
};
const kind = (p: FnoPosition) => (p.product === "MIS" ? "Intraday" : "Overnight");
const px = (v: number | string | null) => (v === null ? "—" : `₹${Number(v).toFixed(2)}`);

function Card({ r }: { r: Row }) {
  const { p } = r;
  const prog = exitProgress(p, r.ltp);
  const ret = r.used > 0 ? (r.pnl / r.used) * 100 : 0;
  return (
    <div className="rounded-lg border border-f-ln bg-f-pn2/50 p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-bold">
            {optionName(p.strike, p.opt)} <span className={p.qty < 0 ? "text-f-dn" : "text-f-up"}>{lotsText(p)}</span>
          </p>
          <p className="text-[11px] text-f-z">
            {kind(p)} · {px(p.avg)} → <span className="text-f-tx">{px(r.ltp)}</span>
          </p>
        </div>
        <div className="text-right">
          <p className={`font-fmono text-lg font-bold tabular-nums ${tone(r.pnl)}`}>{money(r.pnl, true)}</p>
          <p className={`text-[11px] tabular-nums ${tone(r.pnl)}`}>{ret >= 0 ? "+" : ""}{ret.toFixed(1)}%</p>
        </div>
      </div>
      <div className="mt-2.5 flex items-center justify-between text-[11px]">
        <span className="text-f-z">Capital</span>
        <span className="font-fmono tabular-nums">
          {money(r.used)} <span className="text-f-z">· {r.pct}% of capital</span>
        </span>
      </div>
      <div className="mt-1 h-1 overflow-hidden rounded-full bg-f-ln">
        <div className="h-full rounded-full bg-f-am" style={{ width: `${Math.min(100, r.pct * 5)}%` }} />
      </div>
      {prog !== null && (
        <div className="mt-2.5">
          <div className="relative h-1.5 rounded-full bg-gradient-to-r from-f-dn/60 via-f-ln to-f-up/60">
            <span className="absolute top-1/2 h-3 w-1 -translate-y-1/2 rounded bg-f-tx" style={{ left: `calc(${prog * 100}% - 2px)` }} />
          </div>
          <div className="mt-1 flex justify-between text-[10px] text-f-z">
            <span>SL {px(p.stop)}</span>
            <span>Target {px(p.target)}</span>
          </div>
        </div>
      )}
    </div>
  );
}

const SEG = ["bg-f-am", "bg-sky-400", "bg-violet-400", "bg-pink-400", "bg-teal-400"];

/** One bar for the ₹10 lakh: each position's share, pending orders, free. */
function Bar({ rows, held, capital }: { rows: Row[]; held: number; capital: string }) {
  const c = Number(capital);
  const w = (v: number) => `${Math.max(0.6, (v / c) * 100)}%`;
  return (
    <div>
      <div className="flex h-3 overflow-hidden rounded-full bg-f-ln">
        {rows.map((r, i) => (
          <div key={`${r.p.token}${r.p.product}`} className={SEG[i % SEG.length]} style={{ width: w(r.used) }} />
        ))}
        {held > 0 && <div className="bg-f-mu/50" style={{ width: w(held) }} />}
      </div>
      <div className="mt-3 divide-y divide-f-ln">
        {rows.map(({ p, ltp, pnl, used, pct }, i) => (
          <div key={`${p.token}${p.product}`} className="flex items-center gap-3 py-2">
            <span className={`h-2.5 w-2.5 flex-none rounded-sm ${SEG[i % SEG.length]}`} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">
                {optionName(p.strike, p.opt)} <span className="font-normal text-f-z">{lotsText(p)} · {kind(p)}</span>
              </p>
              <p className="text-[11px] text-f-z">
                {px(p.avg)} → {px(ltp)} · SL {px(p.stop)} · Target {px(p.target)}
              </p>
            </div>
            <div className="text-right">
              <p className={`font-fmono text-sm font-bold tabular-nums ${tone(pnl)}`}>{money(pnl, true)}</p>
              <p className="font-fmono text-[11px] tabular-nums text-f-z">
                {money(used)} · {pct}%
              </p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
