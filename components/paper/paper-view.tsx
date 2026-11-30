"use client";

import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";

import { Skeleton } from "@/components/common/price";
import { Page, RequireLogin } from "@/components/auth/require-login";
import { AutoView } from "@/components/paper/auto-view";
import { Holdings } from "@/components/paper/holdings";
import { MtfView } from "@/components/paper/mtf-view";
import { SectionTabs, SegmentSwitch, SummaryBand } from "@/components/paper/paper-top";
import { EmptyState, Funds, Orders, Positions, Trades } from "@/components/paper/sections";
import { useHideAmounts } from "@/components/paper/use-hide";
import { usePaper } from "@/components/paper/use-paper";
import type { Snapshot } from "@/lib/paper/types";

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
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-xl font-semibold tracking-tight md:text-[28px]">Paper trading</h1>
          <div className="flex items-center gap-2">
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
                <SummaryBand f={data.funds} hidden={hidden} phone={segment !== "equity" || tab !== "holdings"} />
                {segment === "mtf" ? (
                  <MtfView snap={data} hidden={hidden} />
                ) : (
                  <div>
                    <SectionTabs value={tab} onChange={setTab} tabs={tabs} />
                    <AnimatePresence mode="wait">
                      <motion.div key={tab} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} className="mt-4">
                        {tab === "holdings" && <Holdings rows={data.holdings} hidden={hidden} onHide={() => setHidden(!hidden)} empty={<EmptyState title="No holdings yet" text="Delivery buys show here from the next day." />} />}
                        {tab === "positions" && <Positions rows={data.positions} snap={data} />}
                        {tab === "orders" && <Orders rows={data.orders} snap={data} />}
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
    <section className="mt-5 rounded-[10px] border border-dashed border-ink-bar px-5 py-10 text-center">
      <p className="font-semibold">Futures &amp; Options</p>
      <p className="mt-1 text-sm text-ink-muted">Coming in a later phase.</p>
    </section>
  );
}

function MarketNote({ snap, fetching }: { snap: Snapshot; fetching: boolean }) {
  return (
    <span title={snap.market_open ? "Fills checked every 3s" : "Orders run at the next open"} className={`hidden min-h-8 items-center gap-2 rounded-md border px-2.5 text-xs md:flex ${snap.market_open ? "border-ink-up/40 text-ink-up" : "border-ink-line text-ink-muted"}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${snap.market_open ? "bg-ink-up" : "bg-ink-faint"} ${fetching ? "animate-pulse" : ""}`} />
      {snap.market_open ? "Live" : "Closed"}
    </span>
  );
}
