"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { endpoints } from "@/lib/api";
import { money, rupees } from "@/lib/format";
import { groupOrders, orderLabel, statusTone, sumPnl } from "@/lib/paper/view";
import type { Holding, PaperFill, PaperOrder, Position, Snapshot } from "@/lib/paper/types";
import { changeClass, Skeleton } from "@/components/common/price";
import { CountUp } from "@/components/common/count-up";
import { Card, Page, RequireLogin } from "@/components/auth/require-login";
import { useSearch } from "@/components/layout/search-palette";
import { useTicket } from "@/components/paper/ticket-provider";
import { useToast } from "@/components/paper/toasts";
import { usePaper, useRefreshPaper } from "@/components/paper/use-paper";

type Tab = "positions" | "holdings" | "orders" | "trades" | "funds";

export function PaperPage() {
  return (
    <RequireLogin>
      <PaperView />
    </RequireLogin>
  );
}

function Tile({ label, value, sub, tone = "", delay = 0 }: { label: string; value: number; sub?: string; tone?: string; delay?: number }) {
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay }} className="rounded-2xl border border-zinc-800/80 bg-zinc-950/60 p-4">
      <p className="text-xs text-zinc-500">{label}</p>
      <p className={`mt-1 text-xl font-semibold tabular-nums ${tone}`}>
        <CountUp value={value} format={(n) => rupees(n.toFixed(2), tone !== "")} />
      </p>
      {sub && <p className="mt-0.5 text-[11px] text-zinc-500">{sub}</p>}
    </motion.div>
  );
}

function PaperView() {
  const snap = usePaper();
  const [tab, setTab] = useState<Tab>("positions");
  const data = snap.data;
  const openOrders = data?.orders.filter((o) => o.status === "OPEN" || o.status === "TRIGGERED").length ?? 0;
  const tabs: { id: Tab; label: string; n?: number }[] = [
    { id: "positions", label: "Positions", n: data?.positions.length },
    { id: "holdings", label: "Holdings", n: data?.holdings.length },
    { id: "orders", label: "Orders", n: openOrders || undefined },
    { id: "trades", label: "Trades", n: data?.trades.length || undefined },
    { id: "funds", label: "Funds" },
  ];

  return (
    <Page>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold sm:text-2xl">Paper trading</h1>
          <p className="text-sm text-zinc-500">Virtual money, real NSE prices. No real orders are ever sent.</p>
        </div>
        {data && <MarketNote snap={data} fetching={snap.isFetching} />}
      </div>

      {snap.error && !data && <p className="mt-10 text-center text-sm text-red-400">{(snap.error as Error).message}</p>}
      {!data && !snap.error && (
        <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-20" />
          ))}
        </div>
      )}
      {data && (
        <>
          <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tile label="Account value" value={Number(data.funds.equity)} sub={`Started with ${rupees(data.funds.opening)}`} />
            <Tile label="Total P&L" value={Number(data.funds.total_pnl)} tone={changeClass(data.funds.total_pnl)} sub={`after ${rupees(data.funds.charges)} charges`} delay={0.05} />
            <Tile label="Today's P&L" value={Number(data.funds.day_pnl)} tone={changeClass(data.funds.day_pnl)} delay={0.1} />
            <Tile label="Available to trade" value={Number(data.funds.available)} sub={`Intraday ${data.funds.leverage}x leverage`} delay={0.15} />
          </div>

          <div className="mt-6 flex gap-1 overflow-x-auto border-b border-zinc-800">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                aria-pressed={tab === t.id}
                className={`relative shrink-0 px-3 py-2 text-sm ${tab === t.id ? "text-zinc-100" : "text-zinc-500 hover:text-zinc-300"}`}
              >
                {t.label}
                {t.n ? <span className="ml-1.5 rounded-full bg-zinc-800 px-1.5 text-[11px] text-zinc-300">{t.n}</span> : null}
                {tab === t.id && <motion.span layoutId="paper-tab" className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-emerald-400" />}
              </button>
            ))}
          </div>

          <AnimatePresence mode="wait">
            <motion.div key={tab} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} className="mt-4">
              {tab === "positions" && <Positions rows={data.positions} />}
              {tab === "holdings" && <Holdings rows={data.holdings} />}
              {tab === "orders" && <Orders rows={data.orders} />}
              {tab === "trades" && <Trades today={data.trades} />}
              {tab === "funds" && <Funds snap={data} />}
            </motion.div>
          </AnimatePresence>
        </>
      )}
    </Page>
  );
}

function MarketNote({ snap, fetching }: { snap: Snapshot; fetching: boolean }) {
  return (
    <span className={`flex items-center gap-2 rounded-full border px-3 py-1 text-xs ${snap.market_open ? "border-emerald-500/40 text-emerald-300" : "border-zinc-700 text-zinc-400"}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${snap.market_open ? "bg-emerald-400" : "bg-zinc-500"} ${fetching ? "animate-pulse" : ""}`} />
      {snap.market_open ? "Live: fills checked every 3s" : "Market closed: new orders run at the next open"}
    </span>
  );
}

function Empty({ text }: { text: string }) {
  const { open } = useSearch();
  return (
    <Card className="py-10 text-center">
      <p className="text-sm text-zinc-400">{text}</p>
      <button type="button" onClick={open} className="mt-4 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium on-accent hover:bg-emerald-500">
        Find a stock to trade
      </button>
      <p className="mt-2 text-[11px] text-zinc-500">or press Ctrl+K, then Buy on the stock page</p>
    </Card>
  );
}

function Pnl({ value, pct }: { value: string; pct?: string | null }) {
  return (
    <span className={`tabular-nums ${changeClass(value)}`}>
      {rupees(value, true)}
      {pct != null && <span className="ml-1 text-[11px] opacity-80">({Number(pct) >= 0 ? "+" : ""}{pct}%)</span>}
    </span>
  );
}

function ProductBadge({ p }: { p: string }) {
  return <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${p === "MIS" ? "bg-violet-500/15 text-violet-400" : "bg-sky-500/15 text-sky-400"}`}>{p}</span>;
}

function useAction() {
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

function Positions({ rows }: { rows: Position[] }) {
  const { open } = useTicket();
  const act = useAction();
  if (!rows.length) return <Empty text="No positions today." />;
  const total = sumPnl(rows.map((r) => r.pnl));
  return (
    <Card className="overflow-hidden p-0 sm:p-0">
      <div className="hidden grid-cols-[1.4fr_0.6fr_0.9fr_0.9fr_1.2fr_auto] gap-3 border-b border-zinc-800 px-4 py-2 text-[11px] uppercase tracking-wide text-zinc-500 md:grid">
        <span>Stock</span>
        <span className="text-right">Qty</span>
        <span className="text-right">Avg</span>
        <span className="text-right">LTP</span>
        <span className="text-right">P&L</span>
        <span className="w-32" />
      </div>
      {rows.map((p) => (
        <motion.div layout key={`${p.symbol}-${p.product}`} className="grid grid-cols-2 gap-2 border-b border-zinc-900 px-4 py-3 text-sm last:border-0 md:grid-cols-[1.4fr_0.6fr_0.9fr_0.9fr_1.2fr_auto] md:items-center md:gap-3">
          <span className="flex items-center gap-2">
            <ProductBadge p={p.product} />
            <Link href={`/stock/${p.symbol}?chart=pro`} className="font-medium hover:underline">
              {p.symbol}
            </Link>
          </span>
          <span className={`text-right tabular-nums ${p.qty > 0 ? "text-emerald-400" : p.qty < 0 ? "text-red-400" : "text-zinc-500"}`}>{p.qty}</span>
          <span className="text-zinc-500 md:text-right md:text-zinc-300 tabular-nums">
            <span className="md:hidden">Avg </span>
            {p.avg ? money(p.avg) : "—"}
          </span>
          <span className="text-right tabular-nums">
            <span className="text-zinc-500 md:hidden">LTP </span>
            {p.ltp ? money(p.ltp) : "—"}
          </span>
          <span className="md:text-right">
            <Pnl value={p.pnl} pct={p.pnl_pct} />
          </span>
          <span className="col-span-2 flex justify-end gap-1.5 md:col-span-1 md:w-32">
            {p.qty !== 0 && (
              <>
                <button type="button" onClick={() => open({ symbol: p.symbol, side: p.qty > 0 ? "buy" : "sell", product: p.product })} className="rounded-md border border-zinc-800 px-2 py-1 text-xs hover:bg-zinc-900">
                  Add
                </button>
                <button
                  type="button"
                  onClick={() => act(() => endpoints.paperExit(p.symbol, p.product), (o) => (o.status === "FILLED" ? `Exited ${o.symbol} @ ${rupees(o.fill_price ?? "0")}` : `Exit queued for ${o.symbol}`))}
                  className="rounded-md bg-zinc-800 px-2 py-1 text-xs font-medium hover:bg-zinc-700"
                >
                  Exit
                </button>
              </>
            )}
          </span>
        </motion.div>
      ))}
      <div className="flex justify-between bg-zinc-900/40 px-4 py-2.5 text-sm">
        <span className="text-zinc-500">Total</span>
        <Pnl value={total} />
      </div>
    </Card>
  );
}

function Holdings({ rows }: { rows: Holding[] }) {
  const { open } = useTicket();
  if (!rows.length) return <Empty text="No delivery holdings yet. Delivery (CNC) buys show here from the next day." />;
  const invested = sumPnl(rows.map((r) => r.invested));
  const value = sumPnl(rows.map((r) => r.value ?? r.invested));
  const pnl = sumPnl(rows.map((r) => r.pnl));
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-3 text-sm">
        <Card className="p-3 sm:p-3">
          <p className="text-[11px] text-zinc-500">Invested</p>
          <p className="tabular-nums">{rupees(invested)}</p>
        </Card>
        <Card className="p-3 sm:p-3">
          <p className="text-[11px] text-zinc-500">Current</p>
          <p className="tabular-nums">{rupees(value)}</p>
        </Card>
        <Card className="p-3 sm:p-3">
          <p className="text-[11px] text-zinc-500">P&L</p>
          <Pnl value={pnl} />
        </Card>
      </div>
      <Card className="overflow-hidden p-0 sm:p-0">
        {rows.map((h) => (
          <div key={h.symbol} className="flex items-center justify-between gap-3 border-b border-zinc-900 px-4 py-3 text-sm last:border-0">
            <div className="min-w-0">
              <Link href={`/stock/${h.symbol}`} className="font-medium hover:underline">
                {h.symbol}
              </Link>
              <p className="text-[11px] text-zinc-500 tabular-nums">
                {h.qty} shares · avg {money(h.avg)} · LTP {h.ltp ? money(h.ltp) : "—"}
              </p>
            </div>
            <div className="text-right">
              <Pnl value={h.pnl} pct={h.pnl_pct} />
              <p className={`text-[11px] tabular-nums ${changeClass(h.day_change)}`}>today {rupees(h.day_change, true)}</p>
            </div>
            <button type="button" onClick={() => open({ symbol: h.symbol, side: "sell", product: "CNC", qty: h.qty })} className="rounded-md bg-red-600/90 px-2.5 py-1 text-xs font-medium on-accent hover:bg-red-500">
              Sell
            </button>
          </div>
        ))}
      </Card>
    </div>
  );
}

function OrderRow({ o, leg }: { o: PaperOrder; leg?: boolean }) {
  const { modify } = useTicket();
  const act = useAction();
  const live = o.status === "OPEN" || o.status === "TRIGGERED";
  return (
    <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-zinc-900 px-4 py-2.5 text-sm last:border-0 ${leg ? "bg-zinc-900/30 pl-9" : ""}`}>
      <span className={`w-10 text-xs font-semibold uppercase ${o.side === "buy" ? "text-emerald-400" : "text-red-400"}`}>{o.side}</span>
      <span className="min-w-24 font-medium">{o.symbol}</span>
      <ProductBadge p={o.product} />
      <span className="text-xs text-zinc-400">{orderLabel(o)}</span>
      <span className="tabular-nums text-zinc-300">× {o.qty}</span>
      {o.amo && live && <span className="rounded bg-sky-500/15 px-1.5 text-[10px] text-sky-400">AMO</span>}
      <span className="ml-auto flex items-center gap-2">
        <span className={`rounded-full px-2 py-0.5 text-[11px] ${statusTone(o.status)}`} title={o.reason}>
          {o.status === "FILLED" && o.fill_price ? `Filled @ ${money(o.fill_price)}` : o.status.toLowerCase()}
        </span>
        {live && o.role !== "SQUAREOFF" && (
          <>
            <button type="button" onClick={() => modify(o)} className="rounded-md border border-zinc-800 px-2 py-0.5 text-xs hover:bg-zinc-900">
              Modify
            </button>
            <button type="button" onClick={() => act(() => endpoints.paperCancel(o.id), (x) => `Cancelled ${x.symbol} order`)} className="rounded-md px-2 py-0.5 text-xs text-red-400 hover:bg-red-500/10">
              Cancel
            </button>
          </>
        )}
      </span>
      {o.reason && !live && <span className="w-full text-[11px] text-zinc-500">{o.reason}</span>}
    </div>
  );
}

function Orders({ rows }: { rows: PaperOrder[] }) {
  const groups = useMemo(() => groupOrders(rows), [rows]);
  if (!rows.length) return <Empty text="No orders today." />;
  return (
    <div className="space-y-4">
      {(["open", "done"] as const).map((k) =>
        groups[k].length ? (
          <div key={k}>
            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-zinc-500">{k === "open" ? "Open orders" : "Executed / closed"}</p>
            <Card className="overflow-hidden p-0 sm:p-0">
              {groups[k].map(({ order, legs }) => (
                <div key={order.id}>
                  <OrderRow o={order} />
                  {legs.map((l) => (
                    <OrderRow key={l.id} o={l} leg />
                  ))}
                </div>
              ))}
            </Card>
          </div>
        ) : null,
      )}
    </div>
  );
}

function FillRow({ f }: { f: PaperFill }) {
  const t = new Date(f.ts * 1000).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" });
  return (
    <div className="grid grid-cols-[auto_1fr_auto] items-center gap-3 border-b border-zinc-900 px-4 py-2.5 text-sm last:border-0">
      <span className="text-[11px] tabular-nums text-zinc-500">
        {f.day.slice(5)} {t}
      </span>
      <span>
        <span className={`mr-2 text-xs font-semibold uppercase ${f.side === "buy" ? "text-emerald-400" : "text-red-400"}`}>{f.side}</span>
        <span className="font-medium">{f.symbol}</span> <ProductBadge p={f.product} />
      </span>
      <span className="text-right tabular-nums">
        {f.qty} @ {money(f.price)}
        <span className="block text-[11px] text-zinc-500">charges {rupees(f.charges)}</span>
      </span>
    </div>
  );
}

function Trades({ today }: { today: PaperFill[] }) {
  const [all, setAll] = useState(false);
  const history = useQuery({ queryKey: ["paper-trades"], queryFn: () => endpoints.paperTrades(), enabled: all });
  const rows = all ? (history.data ?? []) : today;
  return (
    <div className="space-y-3">
      <div className="flex gap-1 text-xs">
        {[false, true].map((v) => (
          <button key={String(v)} type="button" onClick={() => setAll(v)} className={`rounded-lg px-3 py-1 ${all === v ? "bg-zinc-800 text-zinc-100" : "text-zinc-500"}`}>
            {v ? "All trades" : "Today"}
          </button>
        ))}
      </div>
      {rows.length ? (
        <Card className="overflow-hidden p-0 sm:p-0">
          {rows.map((f) => (
            <FillRow key={f.id} f={f} />
          ))}
        </Card>
      ) : all && history.isLoading ? (
        <Skeleton className="h-24" />
      ) : (
        <Empty text={all ? "No trades yet." : "No trades today."} />
      )}
    </div>
  );
}

function Funds({ snap }: { snap: Snapshot }) {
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
  const rows: [string, string, string?][] = [
    ["Opening balance", f.opening],
    ["Realised P&L", f.realized, changeClass(f.realized)],
    ["Unrealised P&L", f.unrealized, changeClass(f.unrealized)],
    ["Charges paid", `-${f.charges}`],
    ["Delivery shares (at cost)", f.delivery_value],
    [`Intraday margin in use (${f.leverage}x)`, f.intraday_margin],
    ["Set aside for open orders", f.blocked],
    ["Available to trade", f.available],
  ];
  return (
    <div className="grid gap-4 md:grid-cols-[1fr_280px]">
      <Card className="p-0 sm:p-0">
        {rows.map(([label, value, tone]) => (
          <p key={label} className="flex justify-between border-b border-zinc-900 px-4 py-2.5 text-sm last:border-0">
            <span className="text-zinc-400">{label}</span>
            <span className={`tabular-nums ${tone ?? ""}`}>{rupees(value)}</span>
          </p>
        ))}
      </Card>
      <Card>
        <p className="text-sm font-medium">Start over</p>
        <p className="mt-1 text-xs text-zinc-500">Removes every paper order and trade and gives you a fresh ₹10,00,000. {f.resets ? `Reset ${f.resets} time(s) so far.` : ""}</p>
        {confirm ? (
          <div className="mt-3 flex gap-2">
            <button type="button" onClick={() => reset.mutate()} disabled={reset.isPending} className="flex-1 rounded-lg bg-red-600 px-3 py-1.5 text-sm font-medium on-accent hover:bg-red-500">
              {reset.isPending ? "Resetting…" : "Yes, reset"}
            </button>
            <button type="button" onClick={() => setConfirm(false)} className="rounded-lg border border-zinc-800 px-3 py-1.5 text-sm">
              No
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirm(true)} className="mt-3 w-full rounded-lg border border-red-500/40 px-3 py-1.5 text-sm text-red-400 hover:bg-red-500/10">
            Reset wallet
          </button>
        )}
        <p className="mt-3 text-[11px] text-zinc-500">Charges use the {f.broker === "angel_one" ? "Angel One" : f.broker} plan.</p>
      </Card>
    </div>
  );
}
