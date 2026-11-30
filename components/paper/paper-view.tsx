"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { endpoints } from "@/lib/api";
import { money, rupees } from "@/lib/format";
import { groupOrders, orderLabel, statusTone, sumPnl } from "@/lib/paper/view";
import type { PaperFill, PaperOrder, Position, Snapshot } from "@/lib/paper/types";
import { changeClass, Skeleton } from "@/components/common/price";
import { Card, Page, RequireLogin } from "@/components/auth/require-login";
import { useSearch } from "@/components/layout/search-palette";
import { AlertsCard } from "@/components/paper/alerts-card";
import { AutoView } from "@/components/paper/auto-view";
import { Holdings } from "@/components/paper/holdings";
import { MtfView } from "@/components/paper/mtf-view";
import { SectionTabs, SegmentSwitch, SummaryBand } from "@/components/paper/paper-top";
import { useHideAmounts } from "@/components/paper/use-hide";
import { useTicket } from "@/components/paper/ticket-provider";
import { useToast } from "@/components/paper/toasts";
import { usePaper, useRefreshPaper } from "@/components/paper/use-paper";

type Tab = "holdings" | "positions" | "orders" | "trades" | "funds" | "auto";
type Segment = "equity" | "mtf" | "fno";

export function PaperPage() {
  return (
    <RequireLogin>
      <PaperView />
    </RequireLogin>
  );
}

const SEGMENTS: { id: Segment; label: string }[] = [
  { id: "equity", label: "Equity" },
  { id: "mtf", label: "MTF" },
  { id: "fno", label: "F&O" },
];

function PaperView() {
  const snap = usePaper();
  const [segment, setSegment] = useState<Segment>("equity");
  const [tab, setTab] = useState<Tab>("holdings");
  const [hidden, setHidden] = useHideAmounts();
  const data = snap.data;
  const openOrders = data?.orders.filter((o) => o.status === "OPEN" || o.status === "TRIGGERED").length ?? 0;
  const tabs: { id: Tab; label: string; n?: number }[] = [
    { id: "holdings", label: "Holdings", n: data?.holdings.length || undefined },
    { id: "positions", label: "Positions", n: data?.positions.length || undefined },
    { id: "orders", label: "Orders", n: openOrders || undefined },
    { id: "trades", label: "Trades", n: data?.trades.length || undefined },
    { id: "funds", label: "Funds" },
    { id: "auto", label: "Auto" },
  ];

  return (
    <Page>
      <div className="ink-page font-plex text-ink-text">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[11px] tracking-[0.06em] text-ink-muted">PAPER ACCOUNT · virtual money, real NSE prices</p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-[28px]">Paper trading</h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {data && <MarketNote snap={data} fetching={snap.isFetching} />}
            <SegmentSwitch value={segment} onChange={setSegment} options={SEGMENTS.map((g) => ({ ...g, n: g.id === "mtf" ? data?.mtf?.length || undefined : undefined }))} />
          </div>
        </div>

        {segment === "fno" ? (
          <FnoSoon />
        ) : (
          <>
            {snap.error && !data && <p className="mt-10 text-center text-sm text-ink-down">{(snap.error as Error).message}</p>}
            {!data && !snap.error && <Skeleton className="mt-6 h-48" />}
            {data && (
              <div className="mt-5 space-y-5">
                <SummaryBand f={data.funds} hidden={hidden} marketOpen={data.market_open} />
                {segment === "mtf" ? (
                  <MtfView snap={data} hidden={hidden} />
                ) : (
                  <div>
                    <SectionTabs value={tab} onChange={setTab} tabs={tabs} />
                    <AnimatePresence mode="wait">
                      <motion.div key={tab} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} className="mt-4">
                        {tab === "holdings" && <Holdings rows={data.holdings} hidden={hidden} onHide={() => setHidden(!hidden)} empty={<Empty text="No delivery holdings yet. Delivery (CNC) buys show here from the next day." />} />}
                        {tab === "positions" && <Positions rows={data.positions} />}
                        {tab === "orders" && <Orders rows={data.orders} />}
                        {tab === "trades" && <Trades today={data.trades} />}
                        {tab === "funds" && <Funds snap={data} />}
                        {tab === "auto" && <AutoView />}
                      </motion.div>
                    </AnimatePresence>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </Page>
  );
}

function FnoSoon() {
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
      <Card className="mt-6 py-12 text-center">
        <p className="text-3xl">📈</p>
        <p className="mt-3 font-medium">Futures & Options</p>
        <p className="mx-auto mt-1 max-w-sm text-sm text-zinc-500">Option chain, lot sizes, expiry and Greeks on paper. Coming in a later phase.</p>
      </Card>
    </motion.div>
  );
}

function MarketNote({ snap, fetching }: { snap: Snapshot; fetching: boolean }) {
  return (
    <span className={`flex min-h-8 items-center gap-2 rounded-md border px-2.5 text-xs ${snap.market_open ? "border-ink-up/40 text-ink-up" : "border-ink-line text-ink-muted"}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${snap.market_open ? "bg-ink-up" : "bg-ink-faint"} ${fetching ? "animate-pulse" : ""}`} />
      {snap.market_open ? "Live: fills checked every 3s" : "Closed: orders run at the next open"}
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
  const tone = p === "MIS" ? "bg-violet-500/15 text-violet-400" : p === "MTF" ? "bg-amber-500/15 text-amber-400" : "bg-sky-500/15 text-sky-400";
  return <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${tone}`}>{p}</span>;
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
    [`MTF: your money in positions (${f.mtf_leverage}x)`, f.mtf_margin],
    ["MTF: funded by broker", f.mtf_funded],
    ["MTF interest so far", `-${f.interest}`],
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
      <div className="md:col-start-2">
        <AlertsCard />
      </div>
    </div>
  );
}
