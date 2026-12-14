"use client";

/** Positions, Orders, Trades and Funds tabs of the Paper page in the ink look. Each has its own
 * desktop and phone layout; the data is the same. */

import { useMutation, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";

import { useDesktop } from "@/hooks/use-desktop";
import { AlertsCard } from "@/components/paper/alerts-card";
import { btn, btnDanger, btnSolid, card, chip, pctText, Sheet, tone } from "@/components/paper/ink";
import { useTicket } from "@/components/paper/ticket-provider";
import { useToast } from "@/components/paper/toasts";
import { useRefreshPaper } from "@/components/paper/use-paper";
import { useSearch } from "@/components/layout/search-palette";
import { endpoints, type ChargeParts } from "@/lib/api";
import { money, rupees } from "@/lib/format";
import { groupOrders, orderLabel, share, sumPnl } from "@/lib/paper/view";
import type { Holding, PaperFill, PaperOrder, Position, Snapshot } from "@/lib/paper/types";

const IST = { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false } as const;
const clock = (iso: string) => new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`).toLocaleTimeString("en-IN", IST);
const tsClock = (ts: number) => new Date(ts * 1000).toLocaleTimeString("en-IN", IST);
const dayLabel = (d: string) => new Date(`${d}T00:00:00+05:30`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
const p100 = (v: string | number) => Math.round(Number(v) * 100);
const rs = (paise: number) => (paise / 100).toFixed(2);

function SideTag({ buy, short }: { buy: boolean; short?: boolean }) {
  return (
    <span className={`grid h-[22px] shrink-0 place-items-center rounded font-num text-[11px] font-semibold ${short ? "w-[22px]" : "w-10"} ${buy ? "bg-ink-text text-ink-on" : "border border-ink-bar bg-ink-raised text-ink-text"}`}>
      {short ? (buy ? "B" : "S") : buy ? "BUY" : "SELL"}
    </span>
  );
}

export function EmptyState({ title, text }: { title: string; text?: string }) {
  const { open } = useSearch();
  return (
    <section className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 rounded-[10px] border border-dashed border-ink-bar px-5 py-5">
      <div className="min-w-0">
        <p className="font-semibold">{title}</p>
        {text && <p className="mt-0.5 text-[13px] text-ink-muted">{text}</p>}
      </div>
      <span className="flex items-center gap-3">
        <kbd className="hidden rounded border border-ink-bar border-b-2 px-1.5 font-num text-[11.5px] text-ink-dim md:inline">Ctrl K</kbd>
        <button type="button" onClick={open} className={`${btnSolid} min-h-10 px-4`}>
          Find a stock
        </button>
      </span>
    </section>
  );
}

export function useAction() {
  const toast = useToast();
  const refresh = useRefreshPaper();
  return (fn: () => Promise<PaperOrder>, done: (o: PaperOrder) => string) =>
    fn()
      .then((o) => {
        refresh();
        toast({ title: done(o), tone: "info" });
      })
      .catch((e: Error) => toast({ title: "Could not do that", body: e.message, tone: "bad" }));
}

const exitedText = (o: PaperOrder) => (o.status === "FILLED" ? `Exited ${o.symbol} @ ${rupees(o.fill_price ?? "0")}` : `Exit queued for ${o.symbol}`);

/* ---------------- Positions ---------------- */

const POS_COLS = "grid grid-cols-[minmax(0,1.8fr)_70px_minmax(0,.9fr)_minmax(0,.9fr)_minmax(0,1.4fr)_128px] items-center gap-3";

export function Positions({ rows, snap }: { rows: Position[]; snap: Snapshot }) {
  const desktop = useDesktop();
  const act = useAction();
  const { open } = useTicket();
  const [sel, setSel] = useState<string | null>(null);
  if (!rows.length) return <EmptyState title="No positions today" />;
  const live = rows.filter((p) => p.qty !== 0);
  const total = sumPnl(rows.map((r) => r.pnl));
  const maxPct = Math.max(0.01, ...rows.map((p) => Math.abs(Number(p.pnl_pct ?? 0))));
  const exitAll = () => live.forEach((p) => act(() => endpoints.paperExit(p.symbol, p.product), exitedText));
  const exit = (p: Position) => act(() => endpoints.paperExit(p.symbol, p.product), exitedText);
  const add = (p: Position) => open({ symbol: p.symbol, side: p.qty > 0 ? "buy" : "sell", product: p.product });

  if (!desktop) {
    const s = rows.find((p) => `${p.symbol}-${p.product}` === sel) ?? null;
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-[13px] text-ink-muted">
            Day P&amp;L <span className={`font-num ${tone(total)}`}>{rupees(total, true)}</span>
          </span>
          {live.length > 0 && (
            <button type="button" onClick={exitAll} className={btnDanger}>
              Exit all
            </button>
          )}
        </div>
        <div className={`${card} overflow-hidden`}>
          {rows.map((p) => (
            <div key={`${p.symbol}-${p.product}`} className={`grid min-h-[58px] grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-2.5 border-b border-ink-soft px-3 py-2.5 last:border-b-0 ${p.qty === 0 ? "opacity-55" : ""}`}>
              <SideTag buy={p.qty >= 0} short />
              <button type="button" onClick={() => setSel(`${p.symbol}-${p.product}`)} className="min-w-0 text-left">
                <span className="block font-semibold">{p.symbol}</span>
                <span className="block truncate font-num text-xs text-ink-muted">
                  {Math.abs(p.qty)} × {p.avg ? money(p.avg) : "—"} · {p.qty === 0 ? "closed" : p.product}
                </span>
              </button>
              <span className="flex items-center gap-2">
                <span className="text-right">
                  <span className={`block font-num font-semibold ${tone(p.pnl)}`}>{rupees(p.pnl, true)}</span>
                  <span className="block font-num text-xs text-ink-muted">LTP {p.ltp ? money(p.ltp) : "—"}</span>
                </span>
                {p.qty !== 0 && (
                  <button type="button" onClick={() => exit(p)} className={`${btn} min-h-8 px-2.5 text-xs`}>
                    Exit
                  </button>
                )}
              </span>
            </div>
          ))}
        </div>
        <Sheet open={!!s} onClose={() => setSel(null)} label="Position details">
          {s && (
            <div>
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-lg font-bold">{s.symbol}</p>
                  <p className="text-xs text-ink-muted">{s.product === "MIS" ? "Intraday" : s.product === "MTF" ? "MTF" : "Delivery"}</p>
                </div>
                <p className={`font-num text-lg font-semibold ${tone(s.pnl)}`}>{rupees(s.pnl, true)}</p>
              </div>
              <dl className="mt-4 grid grid-cols-3 gap-3 rounded-lg border border-ink-line p-3">
                <Stat k="Qty" v={String(s.qty)} />
                <Stat k="Avg" v={s.avg ? money(s.avg) : "—"} />
                <Stat k="LTP" v={s.ltp ? money(s.ltp) : "—"} />
                <Stat k="Realised" v={rupees(s.realized, true)} cls={tone(s.realized)} />
                <Stat k="Unrealised" v={rupees(s.unrealized, true)} cls={tone(s.unrealized)} />
                <Stat k="Change" v={s.pnl_pct != null ? pctText(s.pnl_pct) : "—"} cls={tone(s.pnl_pct)} />
              </dl>
              {s.qty !== 0 && (
                <div className="mt-4 grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => add(s)} className={`${btn} min-h-12`}>
                    Add
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      exit(s);
                      setSel(null);
                    }}
                    className={`${btnSolid} min-h-12`}
                  >
                    Exit
                  </button>
                </div>
              )}
            </div>
          )}
        </Sheet>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_300px] items-start gap-[18px]">
      <section aria-label="Positions" className={`${card} overflow-hidden`}>
        <div className="flex items-center gap-2.5 border-b border-ink-line px-4 py-3">
          <span className="font-semibold">
            {live.length} open{rows.length > live.length ? ` · ${rows.length - live.length} closed` : ""}
          </span>
          <span className="flex-1" />
          {live.length > 0 && (
            <button type="button" onClick={exitAll} className={btnDanger}>
              Exit all
            </button>
          )}
        </div>
        <div className={`${POS_COLS} border-b border-ink-soft px-4 py-2 text-[11.5px] tracking-[0.03em] text-ink-faint`}>
          <span>STOCK</span>
          <span className="text-right">QTY</span>
          <span className="text-right">AVG</span>
          <span className="text-right">LTP</span>
          <span className="text-right">P&amp;L</span>
          <span />
        </div>
        {rows.map((p) => (
          <div key={`${p.symbol}-${p.product}`} className={`${POS_COLS} border-b border-ink-soft px-4 py-3 hover:bg-ink-raised ${p.qty === 0 ? "opacity-55" : ""}`}>
            <span className="flex min-w-0 items-center gap-2">
              <SideTag buy={p.qty >= 0} short />
              <span className="min-w-0">
                <Link href={`/stock/${p.symbol}?chart=pro`} className="block truncate font-semibold hover:underline">
                  {p.symbol}
                </Link>
                <span className="block text-xs text-ink-muted">{p.qty === 0 ? "closed" : p.product === "MIS" ? "MIS · intraday" : `${p.product} · delivery`}</span>
              </span>
            </span>
            <span className="text-right font-num">{p.qty}</span>
            <span className="text-right font-num text-ink-dim">{p.avg ? money(p.avg) : "—"}</span>
            <span className="text-right font-num">{p.ltp ? money(p.ltp) : "—"}</span>
            <span className="text-right">
              <span className={`block font-num font-semibold ${tone(p.pnl)}`}>{rupees(p.pnl, true)}</span>
              <span className="mt-1 flex items-center justify-end gap-2">
                <span className="h-1 w-[70px] overflow-hidden rounded-sm bg-ink-soft">
                  <i className={`block h-1 ${Number(p.pnl) < 0 ? "bg-ink-down" : "bg-ink-up"}`} style={{ width: `${Math.max(3, (Math.abs(Number(p.pnl_pct ?? 0)) / maxPct) * 100)}%` }} />
                </span>
                <span className={`font-num text-xs ${tone(p.pnl)}`}>{p.pnl_pct != null ? pctText(p.pnl_pct) : ""}</span>
              </span>
            </span>
            <span className="flex justify-end gap-1.5">
              {p.qty !== 0 && (
                <>
                  <button type="button" onClick={() => add(p)} className={`${btn} min-h-8 px-2.5 text-xs`}>
                    Add
                  </button>
                  <button type="button" onClick={() => exit(p)} className={`${btnSolid} min-h-8 px-2.5 text-xs`}>
                    Exit
                  </button>
                </>
              )}
            </span>
          </div>
        ))}
        <div className="flex justify-between bg-ink-raised px-4 py-3.5">
          <span className="text-ink-muted">Day P&amp;L</span>
          <span className={`font-num font-semibold ${tone(total)}`}>{rupees(total, true)}</span>
        </div>
      </section>
      <aside className="flex flex-col gap-3.5">
        <div className={`${card} p-4`}>
          <p className="text-xs text-ink-muted">Day P&amp;L</p>
          <p className={`font-num text-[22px] font-semibold ${tone(total)}`}>{rupees(total, true)}</p>
          <p className="mt-1 font-num text-xs text-ink-muted">
            {live.length} open · {rows.length - live.length} closed
          </p>
        </div>
        <div className={`${card} p-4`}>
          <p className="text-xs text-ink-muted">Intraday margin in use ({snap.funds.leverage}x)</p>
          <p className="font-num text-xl font-semibold">{rupees(snap.funds.intraday_margin)}</p>
          <div className="mt-2.5 h-1.5 overflow-hidden rounded-sm bg-ink-soft">
            <i className="block h-1.5 bg-ink-text" style={{ width: `${Math.min(100, Number(share(snap.funds.intraday_margin, snap.funds.available)))}%` }} />
          </div>
          <p className="mt-1.5 font-num text-xs text-ink-faint">of {rupees(snap.funds.available)} available</p>
        </div>
      </aside>
    </div>
  );
}

function Stat({ k, v, cls = "" }: { k: string; v: string; cls?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] text-ink-faint">{k}</dt>
      <dd className={`truncate font-num text-[13.5px] ${cls}`}>{v}</dd>
    </div>
  );
}

/* ---------------- Orders ---------------- */

type Filter = "all" | "open" | "executed" | "cancelled" | "rejected";
const kindOf = (o: PaperOrder): Exclude<Filter, "all"> => (o.status === "FILLED" ? "executed" : o.status === "CANCELLED" ? "cancelled" : o.status === "REJECTED" ? "rejected" : "open");
const STATUS: Record<Exclude<Filter, "all">, { label: string; cls: string; dot: string }> = {
  executed: { label: "Executed", cls: "text-ink-up", dot: "bg-ink-up" },
  open: { label: "Open", cls: "text-ink-text", dot: "bg-ink-text" },
  cancelled: { label: "Cancelled", cls: "text-ink-muted", dot: "bg-ink-muted" },
  rejected: { label: "Rejected", cls: "text-ink-down", dot: "bg-ink-down" },
};
const ORD_COLS = "grid grid-cols-[56px_44px_minmax(0,1.5fr)_70px_minmax(0,1fr)_minmax(0,1.3fr)_260px] items-center gap-3";

/** A pending entry that is not at market yet can be sent at market in one tap. */
const canMarket = (o: PaperOrder) => (o.status === "OPEN" || o.status === "TRIGGERED") && o.role === "ENTRY" && o.kind !== "MARKET";
const marketLabel = (o: PaperOrder) => `${o.side === "buy" ? "Buy" : "Sell"} at market`;
const marketDone = (o: PaperOrder) =>
  o.status === "FILLED" ? `${o.side === "buy" ? "Bought" : "Sold"} ${o.qty} ${o.symbol} @ ${rupees(o.fill_price ?? "0")}` : `${o.symbol}: sent at market (${o.amo ? "next open" : "waiting"})`;

function priceOf(o: PaperOrder): { main: string; note: string } {
  if (o.status === "FILLED" && o.fill_price) return { main: money(o.fill_price), note: "avg fill" };
  if (o.price) return { main: money(o.price), note: o.trigger ? `trigger ${money(o.trigger)}` : "limit" };
  if (o.trigger) return { main: money(o.trigger), note: "trigger" };
  return { main: "Market", note: "" };
}

export function Orders({ rows, snap }: { rows: PaperOrder[]; snap: Snapshot }) {
  const desktop = useDesktop();
  const { modify } = useTicket();
  const act = useAction();
  const { open: openSearch } = useSearch();
  const [f, setF] = useState<Filter>("all");
  const [sel, setSel] = useState<number | null>(null);
  const groups = useMemo(() => {
    const g = groupOrders(rows);
    return [...g.open, ...g.done];
  }, [rows]);
  if (!rows.length) return <EmptyState title="No orders today" text={snap.market_open ? undefined : "Market closed: orders run at the next open."} />;
  const counts = { all: groups.length, open: 0, executed: 0, cancelled: 0, rejected: 0 } as Record<Filter, number>;
  groups.forEach(({ order }) => (counts[kindOf(order)] += 1));
  const shown = f === "all" ? groups : groups.filter(({ order }) => kindOf(order) === f);
  const cancel = (o: PaperOrder) => act(() => endpoints.paperCancel(o.id), (x) => `Cancelled ${x.symbol} order`);
  const toMarket = (o: PaperOrder) => act(() => endpoints.paperModify(o.id, { kind: "MARKET" }), marketDone);
  const isLive = (o: PaperOrder) => (o.status === "OPEN" || o.status === "TRIGGERED") && o.role !== "SQUAREOFF";
  const chips = (
    <div className="flex gap-1.5 overflow-x-auto">
      {(["all", "open", "executed", "cancelled", "rejected"] as Filter[]).map((k) => (
        <button key={k} type="button" aria-pressed={f === k} onClick={() => setF(k)} className={chip(f === k)}>
          {k === "all" ? "All" : STATUS[k].label} <span className="ml-1 font-num opacity-70">{counts[k]}</span>
        </button>
      ))}
    </div>
  );
  const time = (o: PaperOrder) => (o.fill_ts ? tsClock(o.fill_ts) : clock(o.placed_at));

  if (!desktop) {
    const s = rows.find((o) => o.id === sel) ?? null;
    return (
      <div className="space-y-3">
        {chips}
        <div className={`${card} overflow-hidden`}>
          {shown.map(({ order: o, legs }) => (
            <div key={o.id}>
              {[o, ...legs].map((x, i) => {
                const st = STATUS[kindOf(x)];
                return (
                  <button key={x.id} type="button" onClick={() => setSel(x.id)} className={`grid min-h-[58px] w-full grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-2.5 border-b border-ink-soft px-3 py-2.5 text-left last:border-b-0 ${i ? "bg-ink-raised pl-6" : ""}`}>
                    <SideTag buy={x.side === "buy"} />
                    <span className="min-w-0">
                      <span className="block font-semibold">
                        {x.symbol} <span className="font-num text-xs font-normal text-ink-muted">× {x.qty}</span>
                      </span>
                      <span className="block truncate text-xs text-ink-muted">
                        {time(x)} · {orderLabel(x)}
                      </span>
                    </span>
                    <span className="text-right">
                      <span className="block font-num">{priceOf(x).main}</span>
                      <span className={`block text-xs font-semibold ${st.cls}`}>{st.label}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <Sheet open={!!s} onClose={() => setSel(null)} label="Order details">
          {s && (
            <div>
              <div className="flex items-center gap-2">
                <SideTag buy={s.side === "buy"} />
                <p className="text-lg font-bold">{s.symbol}</p>
                <span className="font-num text-sm text-ink-muted">× {s.qty}</span>
              </div>
              <dl className="mt-4 grid grid-cols-2 gap-3 rounded-lg border border-ink-line p-3">
                <Stat k="Type" v={orderLabel(s)} />
                <Stat k="Price" v={priceOf(s).main} />
                <Stat k="Status" v={STATUS[kindOf(s)].label} cls={STATUS[kindOf(s)].cls} />
                <Stat k="Time" v={time(s)} />
              </dl>
              {s.reason && <p className="mt-3 text-[13px] text-ink-muted">{s.reason}</p>}
              {canMarket(s) && (
                <button
                  type="button"
                  onClick={() => {
                    toMarket(s);
                    setSel(null);
                  }}
                  className={`${btnSolid} mt-4 min-h-12 w-full`}
                >
                  {marketLabel(s)}
                </button>
              )}
              {isLive(s) && (
                <div className={`${canMarket(s) ? "mt-2" : "mt-4"} grid grid-cols-2 gap-2`}>
                  <button
                    type="button"
                    onClick={() => {
                      cancel(s);
                      setSel(null);
                    }}
                    className={`${btnDanger} min-h-12`}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSel(null);
                      modify(s);
                    }}
                    className={`${btnSolid} min-h-12`}
                  >
                    Modify
                  </button>
                </div>
              )}
            </div>
          )}
        </Sheet>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_300px] items-start gap-[18px]">
      <section aria-label="Orders" className={`${card} overflow-hidden`}>
        <div className="flex items-center gap-2 border-b border-ink-line px-3 py-2.5">{chips}</div>
        <div className={`${ORD_COLS} border-b border-ink-soft px-4 py-2 text-[11.5px] tracking-[0.03em] text-ink-faint`}>
          <span>TIME</span>
          <span>SIDE</span>
          <span>STOCK</span>
          <span className="text-right">QTY</span>
          <span className="text-right">PRICE</span>
          <span>STATUS</span>
          <span />
        </div>
        {shown.length === 0 && <p className="px-4 py-6 text-center text-sm text-ink-muted">Nothing here.</p>}
        {shown.map(({ order: o, legs }) => (
          <div key={o.id}>
            {[o, ...legs].map((x, i) => {
              const st = STATUS[kindOf(x)];
              const pr = priceOf(x);
              return (
                <div key={x.id} className={`${ORD_COLS} border-b border-ink-soft px-4 py-3 hover:bg-ink-raised ${i ? "bg-ink-raised/60" : ""}`}>
                  <span className="font-num text-[12.5px] text-ink-muted">{i ? "↳" : time(x)}</span>
                  <SideTag buy={x.side === "buy"} />
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{x.symbol}</span>
                    <span className="block truncate text-xs text-ink-muted">
                      {orderLabel(x)}
                      {x.amo && isLive(x) ? " · AMO" : ""}
                    </span>
                  </span>
                  <span className="text-right font-num">{x.qty}</span>
                  <span className="text-right">
                    <span className="block font-num">{pr.main}</span>
                    {pr.note && <span className="block text-[11.5px] text-ink-faint">{pr.note}</span>}
                  </span>
                  <span className="min-w-0">
                    <span className={`inline-flex items-center gap-1.5 text-[12.5px] font-semibold ${st.cls}`}>
                      <i className={`h-[7px] w-[7px] rounded-full ${st.dot}`} />
                      {st.label}
                    </span>
                    {x.reason && <span className="block truncate text-[11.5px] text-ink-faint" title={x.reason}>{x.reason}</span>}
                  </span>
                  <span className="flex justify-end gap-1.5">
                    {canMarket(x) && (
                      <button type="button" onClick={() => toMarket(x)} className={`${btnSolid} min-h-8 whitespace-nowrap px-2.5 text-xs`}>
                        {marketLabel(x)}
                      </button>
                    )}
                    {isLive(x) && (
                      <>
                        <button type="button" onClick={() => modify(x)} className={`${btn} min-h-8 px-2.5 text-xs`}>
                          Modify
                        </button>
                        <button type="button" onClick={() => cancel(x)} className={`${btnDanger} min-h-8 px-2.5 text-xs`}>
                          Cancel
                        </button>
                      </>
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        ))}
      </section>
      <aside className="flex flex-col gap-3.5">
        <div className={`${card} p-4`}>
          <p className="text-xs text-ink-muted">Today&apos;s orders</p>
          <p className="font-num text-[22px] font-semibold">{groups.length}</p>
          <div className="mt-3 flex h-2 gap-0.5 overflow-hidden rounded-sm">
            {(["executed", "open", "cancelled", "rejected"] as const).map((k) => (counts[k] ? <i key={k} className={STATUS[k].dot} style={{ width: `${(counts[k] / groups.length) * 100}%` }} /> : null))}
          </div>
          <dl className="mt-3 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1.5 text-[13px]">
            {(["executed", "open", "cancelled", "rejected"] as const).map((k) => (
              <div key={k} className="contents">
                <dt className="text-ink-muted">
                  <i className={`mr-2 inline-block h-2 w-2 ${STATUS[k].dot}`} />
                  {STATUS[k].label}
                </dt>
                <dd className="text-right font-num">{counts[k]}</dd>
              </div>
            ))}
          </dl>
        </div>
        {Number(snap.funds.blocked) > 0 && (
          <div className={`${card} p-4`}>
            <p className="text-xs text-ink-muted">Held for open orders</p>
            <p className="font-num text-xl font-semibold">{rupees(snap.funds.blocked)}</p>
          </div>
        )}
        <button type="button" onClick={openSearch} className={`${btnSolid} min-h-12 justify-between px-4 text-sm`}>
          New order <kbd className="rounded border border-ink-bar px-1.5 font-num text-xs font-medium">Ctrl K</kbd>
        </button>
      </aside>
    </div>
  );
}

/* ---------------- Trades ---------------- */

const TR_COLS = "grid grid-cols-[56px_44px_minmax(0,1.4fr)_70px_minmax(0,1fr)_minmax(0,1fr)_minmax(0,.9fr)] items-center gap-3";

function csv(rows: PaperFill[]) {
  const head = "date,time,side,symbol,product,qty,price,value,charges";
  const body = rows.map((f) => [f.day, tsClock(f.ts), f.side, f.symbol, f.product, f.qty, f.price, rs(p100(f.price) * f.qty), f.charges].join(","));
  const url = URL.createObjectURL(new Blob([[head, ...body].join("\n")], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "paper-trades.csv";
  a.click();
  URL.revokeObjectURL(url);
}

export function Trades({ today }: { today: PaperFill[] }) {
  const desktop = useDesktop();
  const [all, setAll] = useState(false);
  const history = useQuery({ queryKey: ["paper-trades"], queryFn: () => endpoints.paperTrades(), enabled: all });
  const rows = useMemo(() => (all ? (history.data ?? []) : today), [all, history.data, today]);
  const days = useMemo(() => {
    const m = new Map<string, PaperFill[]>();
    for (const f of rows) m.set(f.day, [...(m.get(f.day) ?? []), f]);
    return [...m.entries()];
  }, [rows]);
  const turnover = rs(rows.reduce((t, f) => t + p100(f.price) * f.qty, 0));
  const charges = sumPnl(rows.map((f) => f.charges));
  const toggle = (
    <div className="flex gap-1.5">
      <button type="button" aria-pressed={!all} onClick={() => setAll(false)} className={chip(!all)}>
        Today
      </button>
      <button type="button" aria-pressed={all} onClick={() => setAll(true)} className={chip(all)}>
        All trades
      </button>
    </div>
  );
  const body = rows.length ? null : all && history.isLoading ? <div className="h-24 animate-pulse rounded-[10px] bg-ink-raised" /> : <EmptyState title={all ? "No trades yet" : "No trades today"} />;

  if (!desktop) {
    return (
      <div className="space-y-3">
        {toggle}
        {body ?? (
          <div className={`${card} overflow-hidden`}>
            {days.map(([d, fills]) => (
              <div key={d}>
                <div className="flex justify-between border-b border-ink-soft bg-ink-raised px-3 py-2 text-xs">
                  <span className="font-semibold text-ink-dim">
                    {dayLabel(d)} · {fills.length} fill{fills.length === 1 ? "" : "s"}
                  </span>
                  <span className="text-ink-muted">
                    charges <span className="font-num">{sumPnl(fills.map((f) => f.charges))}</span>
                  </span>
                </div>
                {fills.map((f) => (
                  <div key={f.id} className="grid min-h-[56px] grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-2.5 border-b border-ink-soft px-3 py-2.5 last:border-b-0">
                    <SideTag buy={f.side === "buy"} />
                    <span className="min-w-0">
                      <span className="block font-semibold">{f.symbol}</span>
                      <span className="block font-num text-xs text-ink-muted">
                        {tsClock(f.ts)} · {f.qty} × {money(f.price)}
                      </span>
                    </span>
                    <span className="text-right">
                      <span className="block font-num">{money(rs(p100(f.price) * f.qty))}</span>
                      <span className="block font-num text-xs text-ink-faint">{f.product}</span>
                    </span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_300px] items-start gap-[18px]">
      <section aria-label="Trades" className={`${card} overflow-hidden`}>
        <div className="flex items-center gap-2 border-b border-ink-line px-3 py-2.5">
          {toggle}
          <span className="flex-1" />
          {rows.length > 0 && (
            <button type="button" onClick={() => csv(rows)} className={btn}>
              Download CSV
            </button>
          )}
        </div>
        {body ? (
          <div className="p-3">{body}</div>
        ) : (
          <>
            <div className={`${TR_COLS} border-b border-ink-soft px-4 py-2 text-[11.5px] tracking-[0.03em] text-ink-faint`}>
              <span>TIME</span>
              <span>SIDE</span>
              <span>STOCK</span>
              <span className="text-right">QTY</span>
              <span className="text-right">PRICE</span>
              <span className="text-right">VALUE</span>
              <span className="text-right">CHARGES</span>
            </div>
            {days.map(([d, fills]) => (
              <div key={d}>
                <div className="flex justify-between border-b border-ink-soft bg-ink-raised px-4 py-2 text-[12.5px]">
                  <span className="font-semibold text-ink-dim">{dayLabel(d)}</span>
                  <span className="text-ink-muted">
                    {fills.length} fill{fills.length === 1 ? "" : "s"} · charges <span className="font-num">{sumPnl(fills.map((f) => f.charges))}</span>
                  </span>
                </div>
                {fills.map((f) => (
                  <div key={f.id} className={`${TR_COLS} border-b border-ink-soft px-4 py-2.5 hover:bg-ink-raised`}>
                    <span className="font-num text-[12.5px] text-ink-muted">{tsClock(f.ts)}</span>
                    <SideTag buy={f.side === "buy"} />
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{f.symbol}</span>
                      <span className="block text-xs text-ink-muted">{f.product}</span>
                    </span>
                    <span className="text-right font-num">{f.qty}</span>
                    <span className="text-right font-num">{money(f.price)}</span>
                    <span className="text-right font-num text-ink-dim">{money(rs(p100(f.price) * f.qty))}</span>
                    <span className="text-right font-num text-ink-down">{money(f.charges)}</span>
                  </div>
                ))}
              </div>
            ))}
          </>
        )}
      </section>
      <aside className={`${card} p-4`}>
        <p className="text-xs text-ink-muted">{all ? "All trades" : "Today"}</p>
        <dl className="mt-2.5 grid grid-cols-[1fr_auto] gap-x-3 gap-y-2 text-[13px]">
          <dt className="text-ink-muted">Fills</dt>
          <dd className="text-right font-num">{rows.length}</dd>
          <dt className="text-ink-muted">Turnover</dt>
          <dd className="text-right font-num">{rupees(turnover)}</dd>
          <dt className="text-ink-muted">Charges</dt>
          <dd className="text-right font-num text-ink-down">{rupees(charges)}</dd>
        </dl>
      </aside>
    </div>
  );
}

/* ---------------- Funds ---------------- */

const PART_ROWS: { key: keyof ChargeParts; name: string; rule: string }[] = [
  { key: "brokerage", name: "Brokerage", rule: "broker plan" },
  { key: "stt", name: "STT", rule: "securities transaction tax" },
  { key: "exchange", name: "Exchange charge", rule: "NSE" },
  { key: "sebi", name: "SEBI fee", rule: "₹10 per crore" },
  { key: "stamp", name: "Stamp duty", rule: "on buy only" },
  { key: "dp", name: "DP charge", rule: "per stock sold, delivery" },
  { key: "gst", name: "GST", rule: "18%" },
];

type SaleRow = { key: string; date: string; title: string; sub: string; product: PaperFill["product"]; qty: number; price: string; day?: string; gain?: string };

function SaleCharges({ row, open, onToggle }: { row: SaleRow; open: boolean; onToggle: () => void }) {
  const q = useQuery({
    queryKey: ["paper-charges", row.product, row.qty, row.price, row.day ?? "now"],
    queryFn: () => endpoints.paperCharges({ product: row.product, side: "sell", qty: row.qty, price: row.price, day: row.day }),
    enabled: open,
    staleTime: Infinity,
  });
  const value = rs(p100(row.price) * row.qty);
  const c = q.data;
  return (
    <div className="border-b border-ink-soft last:border-b-0">
      <button type="button" aria-expanded={open} onClick={onToggle} className="grid w-full grid-cols-[minmax(0,1fr)_auto_14px] items-center gap-3 px-4 py-3 text-left md:grid-cols-[70px_minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.1fr)_14px]">
        <span className="hidden font-num text-[12.5px] text-ink-muted md:block">{row.date}</span>
        <span className="min-w-0">
          <span className="block truncate font-semibold">{row.title}</span>
          <span className="block truncate text-xs text-ink-faint">{row.sub}</span>
        </span>
        <span className="hidden text-right md:block">
          <span className="block text-[11px] text-ink-faint">Sale value</span>
          <span className="font-num">{money(value)}</span>
        </span>
        <span className="hidden text-right md:block">
          <span className="block text-[11px] text-ink-faint">Charges</span>
          <span className="font-num text-ink-down">{c ? `-${money(c.total)}` : "—"}</span>
        </span>
        <span className="text-right">
          <span className="block text-[11px] text-ink-faint">To your funds</span>
          <span className="font-num font-semibold">{c ? money(rs(p100(value) - p100(c.total))) : money(value)}</span>
        </span>
        <span className={`text-ink-muted transition-transform ${open ? "rotate-180" : ""}`} aria-hidden>
          ⌄
        </span>
      </button>
      {open && (
        <div className="grid gap-5 bg-ink-raised px-4 pb-4 pt-1 md:grid-cols-2">
          <div>
            <p className="mb-1.5 mt-2.5 text-xs text-ink-muted">Charges on this sale</p>
            {!c ? (
              <div className="h-28 animate-pulse rounded bg-ink-soft" />
            ) : (
              <>
                {PART_ROWS.map((p) => (
                  <div key={p.key} className="grid grid-cols-[minmax(0,1fr)_auto_70px] gap-2.5 border-b border-dashed border-ink-line py-1.5 text-[13px]">
                    <span>{p.name}</span>
                    <span className="text-[11.5px] text-ink-faint">{p.rule}</span>
                    <span className="text-right font-num">{Number(c[p.key]) ? money(c[p.key]) : "—"}</span>
                  </div>
                ))}
                <div className="flex justify-between pt-2 font-semibold">
                  <span>Total</span>
                  <span className="font-num text-ink-down">{money(c.total)}</span>
                </div>
              </>
            )}
          </div>
          <div>
            <p className="mb-1.5 mt-2.5 text-xs text-ink-muted">Money</p>
            <div className="flex flex-col gap-1.5 text-[13px]">
              <Line k="Sale value" v={money(value)} />
              <Line k="Charges" v={c ? `-${money(c.total)}` : "—"} cls="text-ink-down" />
              <div className="flex justify-between border-t border-ink-bar pt-2 font-bold">
                <span>To your funds</span>
                <span className="font-num">{c ? money(rs(p100(value) - p100(c.total))) : "—"}</span>
              </div>
              {row.gain !== undefined && c && (
                <div className="mt-2 flex justify-between">
                  <span className="text-ink-dim">Profit after these charges</span>
                  <span className={`font-num font-semibold ${tone(rs(p100(row.gain) - p100(c.total)))}`}>{rupees(rs(p100(row.gain) - p100(c.total)), true)}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Line({ k, v, cls = "" }: { k: string; v: string; cls?: string }) {
  return (
    <div className="flex justify-between">
      <span className="text-ink-dim">{k}</span>
      <span className={`font-num ${cls}`}>{v}</span>
    </div>
  );
}

function SellCharges({ holdings }: { holdings: Holding[] }) {
  const [view, setView] = useState<"past" | "now">("past");
  const [open, setOpen] = useState<string | null>(null);
  const [pick, setPick] = useState<string | null>(holdings[0]?.symbol ?? null);
  const history = useQuery({ queryKey: ["paper-trades"], queryFn: () => endpoints.paperTrades(), enabled: view === "past" });
  const past: SaleRow[] = (history.data ?? [])
    .filter((f) => f.side === "sell")
    .slice(0, 12)
    .map((f) => ({ key: `f${f.id}`, date: dayLabel(f.day).replace(/^\w+, /, ""), title: `Sold ${f.symbol}`, sub: `${f.qty} × ${money(f.price)} · ${f.product}`, product: f.product, qty: f.qty, price: f.price, day: f.day }));
  const h = holdings.find((x) => x.symbol === pick);
  const now: SaleRow[] = h && h.ltp ? [{ key: `now-${h.symbol}`, date: "now", title: `Sell all ${h.symbol}`, sub: `${h.qty} × ${money(h.ltp)} · CNC`, product: "CNC", qty: h.qty, price: h.ltp, gain: h.pnl }] : [];
  const list = view === "past" ? past : now;
  return (
    <section aria-label="Charges when you sell" className={`${card} overflow-hidden`}>
      <div className="flex flex-wrap items-center gap-2.5 border-b border-ink-line px-4 py-3">
        <span className="font-semibold">Charges when you sell</span>
        <span className="flex-1" />
        <div className="flex gap-1">
          <button type="button" aria-pressed={view === "past"} onClick={() => setView("past")} className={chip(view === "past")}>
            Past sells
          </button>
          <button type="button" aria-pressed={view === "now"} onClick={() => setView("now")} className={chip(view === "now")}>
            If you sell now
          </button>
        </div>
      </div>
      {view === "now" && (
        <div className="flex gap-1.5 overflow-x-auto px-4 pt-3">
          {holdings.map((x) => (
            <button key={x.symbol} type="button" aria-pressed={pick === x.symbol} onClick={() => setPick(x.symbol)} className={chip(pick === x.symbol)}>
              {x.symbol}
            </button>
          ))}
        </div>
      )}
      {view === "past" && history.isLoading && <div className="m-4 h-16 animate-pulse rounded bg-ink-raised" />}
      {list.length === 0 && !(view === "past" && history.isLoading) && <p className="px-4 py-6 text-center text-sm text-ink-muted">{view === "past" ? "No sells yet." : "No holdings to sell."}</p>}
      {list.map((r) => (
        <SaleCharges key={r.key} row={r} open={view === "now" || open === r.key} onToggle={() => setOpen(open === r.key ? null : r.key)} />
      ))}
    </section>
  );
}

export function Funds({ snap }: { snap: Snapshot }) {
  const desktop = useDesktop();
  const f = snap.funds;
  const toast = useToast();
  const refresh = useRefreshPaper();
  const [confirm, setConfirm] = useState(false);
  const reset = useMutation({
    mutationFn: endpoints.paperReset,
    onSuccess: () => {
      refresh();
      setConfirm(false);
      toast({ title: "Wallet reset to ₹10,00,000", tone: "info" });
    },
  });
  const costs = rs(p100(f.charges) + p100(f.interest));
  const steps: { k: string; v: string; op?: string; cls?: string }[] = [
    { k: "Opening", v: f.opening },
    { k: "Unrealised", v: f.unrealized, op: Number(f.unrealized) < 0 ? "−" : "+", cls: tone(f.unrealized) },
    { k: "Realised", v: f.realized, op: Number(f.realized) < 0 ? "−" : "+", cls: tone(f.realized) },
    { k: "Charges + interest", v: costs, op: "−", cls: "text-ink-down" },
  ];
  const where: { k: string; v: string; bar: string }[] = [
    { k: "Available cash", v: f.available, bar: "bg-ink-bar" },
    { k: "Delivery shares (cost)", v: f.delivery_value, bar: "bg-ink-text" },
    { k: "Intraday margin", v: f.intraday_margin, bar: "bg-ink-dim" },
    { k: "MTF, your money", v: f.mtf_margin, bar: "bg-ink-warn" },
    { k: "Held for open orders", v: f.blocked, bar: "bg-ink-muted" },
  ].filter((w) => Number(w.v) > 0 || w.k === "Available cash");
  const whole = rs(where.reduce((t, w) => t + p100(w.v), 0));

  const statement: ReactNode = desktop ? (
    <section aria-label="Account value" className={`${card} overflow-hidden`}>
      <div className="border-b border-ink-line px-4 py-3 font-semibold">From ₹{money(f.opening).replace(/\.00$/, "")} to today</div>
      <div className="grid grid-cols-[1fr_20px_1fr_20px_1fr_20px_1fr_20px_1.15fr] items-center p-4">
        {steps.map((s, i) => (
          <div key={s.k} className="contents">
            {i > 0 && <span className={`text-center font-num ${s.op === "−" ? "text-ink-down" : "text-ink-up"}`}>{s.op}</span>}
            <div className="min-w-0">
              <p className="text-xs text-ink-muted">{s.k}</p>
              <p className={`truncate font-num font-semibold ${s.cls ?? ""}`}>{money(String(Math.abs(Number(s.v))))}</p>
            </div>
          </div>
        ))}
        <span className="text-center font-num text-ink-muted">=</span>
        <div className="rounded-md bg-ink-text px-2.5 py-2 text-ink-on">
          <p className="text-xs opacity-70">Account value</p>
          <p className="font-num font-bold">{money(f.equity)}</p>
        </div>
      </div>
    </section>
  ) : (
    <section aria-label="Account value" className={`${card} overflow-hidden`}>
      {steps.map((s) => (
        <div key={s.k} className="flex justify-between border-b border-ink-soft px-3 py-2.5">
          <span className="text-ink-dim">
            {s.op && <span className={`mr-1 font-num ${s.op === "−" ? "text-ink-down" : "text-ink-up"}`}>{s.op}</span>}
            {s.k}
          </span>
          <span className={`font-num ${s.cls ?? ""}`}>{money(String(Math.abs(Number(s.v))))}</span>
        </div>
      ))}
      <div className="flex justify-between bg-ink-text px-3 py-3 font-bold text-ink-on">
        <span>Account value</span>
        <span className="font-num">{money(f.equity)}</span>
      </div>
    </section>
  );

  const whereCard = (
    <div className={`${card} p-4`}>
      <p className="text-xs text-ink-muted">Where your money is</p>
      <div className="mt-3 flex flex-col gap-3">
        {where.map((w) => (
          <div key={w.k}>
            <div className="flex justify-between text-[13px]">
              <span>{w.k}</span>
              <span className="font-num">{money(w.v)}</span>
            </div>
            <div className="mt-1.5 h-1.5 rounded-sm bg-ink-soft">
              <i className={`block h-1.5 rounded-sm ${w.bar}`} style={{ width: `${Math.max(1, Number(share(w.v, whole)))}%` }} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );

  const resetCard = (
    <section aria-label="Start over" className="rounded-[10px] border border-ink-down/25 bg-ink-down/5 p-4">
      <p className="font-semibold">Start over</p>
      <p className="mt-1 text-[13px] text-ink-muted">
        Fresh ₹10,00,000.{f.resets ? ` Used ${f.resets} time${f.resets === 1 ? "" : "s"}.` : ""}
      </p>
      {confirm ? (
        <div className="mt-3 flex gap-2">
          <button type="button" onClick={() => reset.mutate()} disabled={reset.isPending} className={`${btnDanger} flex-1 bg-ink-down/10`}>
            {reset.isPending ? "Resetting…" : "Yes, reset"}
          </button>
          <button type="button" onClick={() => setConfirm(false)} className={btn}>
            No
          </button>
        </div>
      ) : (
        <button type="button" onClick={() => setConfirm(true)} className={`${btnDanger} mt-3 min-h-11 w-full`}>
          Reset wallet
        </button>
      )}
    </section>
  );

  const chargesCard = (
    <div className={`${card} p-4`}>
      <p className="text-xs text-ink-muted">Charges paid</p>
      <p className="font-num text-xl font-semibold text-ink-down">{rupees(f.charges)}</p>
      {Number(f.interest) > 0 && (
        <p className="mt-1 font-num text-xs text-ink-warn">
          + MTF interest {rupees(f.interest)}
        </p>
      )}
      <p className="mt-1 text-xs text-ink-faint">{f.broker === "angel_one" ? "Angel One" : f.broker} plan</p>
    </div>
  );

  if (!desktop) {
    return (
      <div className="space-y-3">
        {statement}
        {whereCard}
        <SellCharges holdings={snap.holdings} />
        {chargesCard}
        {resetCard}
        <AlertsCard />
      </div>
    );
  }
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_300px] items-start gap-[18px]">
      <div className="flex min-w-0 flex-col gap-[18px]">
        {statement}
        <SellCharges holdings={snap.holdings} />
      </div>
      <aside className="flex flex-col gap-3.5">
        {whereCard}
        {chargesCard}
        {resetCard}
        <AlertsCard />
      </aside>
    </div>
  );
}

