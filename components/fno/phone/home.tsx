"use client";

import Link from "next/link";
import { useContext } from "react";

import { CallBell } from "@/components/fno/book/call-bell";
import { Signed } from "@/components/fno/live/bits";
import { LogoMark } from "@/components/layout/logo-mark";
import { ClosedRow, OrderTimeline, PendingRow, PositionCard } from "@/components/fno/phone/paper-cards";
import { Cap, NUM, PnlBar, Spark, WinRing, pnlText, pnlTone } from "@/components/fno/phone/ui";
import { PhoneBarSlot, useSim } from "@/components/fno/sim/sim-context";
import type { FnoPaperApi } from "@/hooks/use-fno-paper";
import { f2, pc, sg, type Bar, type LiveSnapshot, type Price } from "@/lib/fno/live";
import { doneOrders, openPositions, pnlTitle, pendingOrders, type FnoPosition } from "@/lib/fno/paper";
import type { HomeTab, PhoneView } from "@/lib/fno/phone";

const TABS: { key: HomeTab; label: string }[] = [
  { key: "explore", label: "Explore" },
  { key: "positions", label: "Positions" },
  { key: "orders", label: "Orders" },
];

/** F&O home on phones: index cards, Explore / Positions / Orders and the day's P&L. */
export function PhoneHome({
  snap,
  tab,
  bars,
  paper,
  go,
}: {
  snap: LiveSnapshot;
  tab: HomeTab;
  bars: Bar[];
  paper: FnoPaperApi;
  go: (v: PhoneView, replace?: boolean) => void;
}) {
  const sim = useSim() !== null;
  const simBar = useContext(PhoneBarSlot);
  const pnl = paper.pnl;
  const open = openPositions(paper.paper);
  const closed = (paper.paper?.positions ?? []).filter((p) => p.qty === 0);
  const pending = pendingOrders(paper.paper);
  const done = doneOrders(paper.paper);
  const counts: Record<HomeTab, number> = { explore: 0, positions: open.length, orders: pending.length };
  const card = (p: FnoPosition) => <PositionCard key={`${p.token}-${p.product}`} p={p} paper={paper} onOpen={() => go({ name: "chart", token: p.token })} />;
  const failed = paper.exit.error ?? paper.cancel.error;
  const cards: { name: string; p: Price | null; chart?: boolean; onClick?: () => void }[] = [
    { name: "NIFTY 50", p: snap.spot, chart: true, onClick: () => go({ name: "nifty" }) },
    { name: "NIFTY FUT", p: snap.future },
    { name: "INDIA VIX", p: snap.vix },
  ];
  return (
    <div className="flex h-[calc(100dvh-var(--sim-top,0px))] flex-col overflow-hidden" data-testid="phone-home">
      <PhoneTop />
      {simBar}

      <div className="flex flex-none gap-2 overflow-x-auto px-4 pb-3">
        {cards.map((c) => (
          <button
            key={c.name}
            type="button"
            disabled={!c.onClick}
            onClick={c.onClick}
            className={`w-[150px] flex-none rounded-[14px] border bg-f-pn px-3 py-2.5 text-left ${c.onClick ? "border-f-ln2" : "border-f-ln"}`}
          >
            <Cap className="text-f-mu">{c.name}</Cap>
            <b className={`${NUM} mt-0.5 block text-[15px]`}>{f2(c.p?.ltp)}</b>
            <Signed value={c.p ? Number(c.p.change) : null} className="text-[11px] font-semibold">
              {c.p ? `${sg(c.p.change)} (${pc(c.p.change_pct)})` : "—"}
            </Signed>
            {c.chart && <Spark bars={bars} base={Number(snap.spot.prev)} w={126} h={26} className="mt-1.5" />}
          </button>
        ))}
      </div>

      <div className="flex flex-none gap-1.5 border-b border-f-ln px-4 pb-2.5" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => go({ name: "home", tab: t.key }, true)}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-[10px] border py-2 text-[13px] font-bold ${
              tab === t.key ? "border-f-am bg-f-am text-f-on" : "border-f-ln text-f-z"
            }`}
          >
            {t.label}
            {t.key !== "explore" && (
              <span className={`${NUM} grid h-[18px] min-w-[18px] place-items-center rounded-full px-1 text-[10.5px] ${tab === t.key ? "bg-f-on text-f-am" : "bg-f-ln2 text-f-tx"}`}>
                {counts[t.key]}
              </span>
            )}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4 pt-3.5">
        {failed && (
          <p className="mb-2.5 rounded-[10px] border border-f-dn/40 px-3 py-2 text-xs text-f-dn" role="alert">
            {failed.message}
          </p>
        )}
        {tab === "explore" && (
          <>
            <div className="rounded-2xl border border-f-ln bg-gradient-to-b from-f-pn2 to-f-pn p-3.5" data-testid="nifty-hero">
              <div className="flex justify-between">
                <Cap>Nifty 50 · options</Cap>
                <Cap>{snap.expiry ? `${snap.expiries.find((e) => e.date === snap.expiry)?.days ?? 0} days to expiry` : ""}</Cap>
              </div>
              <div className="mt-1.5 flex items-end justify-between gap-3">
                <div>
                  <div className={`${NUM} text-[26px] font-extrabold tracking-tight`}>{f2(snap.spot.ltp)}</div>
                  <Signed value={Number(snap.spot.change)} className="text-xs font-semibold">
                    {sg(snap.spot.change)} ({pc(snap.spot.change_pct)})
                  </Signed>
                </div>
                <div className="w-[130px]">
                  <Spark bars={bars} base={Number(snap.spot.prev)} w={130} h={44} />
                </div>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2.5">
                <button type="button" onClick={() => go({ name: "chart", token: null })} className="rounded-[13px] border border-f-ln2 bg-f-pn py-3 font-extrabold">
                  Chart
                </button>
                <button type="button" onClick={() => go({ name: "chain" })} className="rounded-[13px] bg-f-am py-3 font-extrabold text-f-on">
                  Option chain
                </button>
              </div>
            </div>
            <b className="mb-2 mt-5 block text-[15px]">Open positions</b>
            {open.length ? open.map(card) : <Empty>No open positions</Empty>}
          </>
        )}
        {tab === "positions" && (
          <>
            <div className="rounded-2xl border border-f-ln bg-gradient-to-b from-f-pn2 to-f-pn p-3.5">
              <div className="flex items-start justify-between">
                <div>
                  <Cap>{pnlTitle(pnl.title)}</Cap>
                  <div className={`${NUM} mt-0.5 text-[30px] font-extrabold tracking-tight ${pnlTone(pnl.total)}`}>{pnlText(pnl.total)}</div>
                </div>
                <WinRing wins={pnl.wins} trades={pnl.trades} size={52} />
              </div>
              <Minis
                items={[
                  ["Booked", pnlText(pnl.realised)],
                  ["Open", pnlText(pnl.open)],
                  ["Won", `${pnl.wins} of ${pnl.trades}`],
                ]}
              />
            </div>
            <b className="mb-2 mt-5 block text-[15px]">Open · {open.length}</b>
            {open.length ? open.map(card) : <Empty>No open positions</Empty>}
            <b className="mb-2 mt-5 block text-[15px]">{pnl.title === "Today" ? "Closed today" : `Closed · ${pnl.title}`} · {closed.length}</b>
            {closed.length ? (
              <div className="rounded-2xl border border-f-ln bg-f-pn px-3.5">
                {closed.map((p) => (
                  <ClosedRow key={`${p.token}-${p.product}`} p={p} />
                ))}
              </div>
            ) : (
              <Empty>No trades today</Empty>
            )}
          </>
        )}
        {tab === "orders" && (
          <>
            <b className="mb-2 block text-[15px]">Pending · {pending.length}</b>
            {pending.length ? pending.map((o) => <PendingRow key={o.id} o={o} paper={paper} />) : <Empty>No pending orders</Empty>}
            <b className="mb-2 mt-5 block text-[15px]">{pnl.title} · {done.length}</b>
            {done.length ? <OrderTimeline orders={done} /> : <Empty>No orders today</Empty>}
          </>
        )}
      </div>

      {tab !== "positions" && <PnlBar pnl={pnl} open={open.length} onOpen={() => go({ name: "home", tab: "positions" }, true)} />}
      <BottomNav active={sim ? "Sim" : "Live"} />
    </div>
  );
}

function Minis({ items }: { items: [string, string][] }) {
  return (
    <div className="mt-3 grid grid-cols-3 gap-2">
      {items.map(([k, v]) => (
        <div key={k} className="rounded-[10px] border border-f-ln bg-f-bg px-2.5 py-1.5">
          <Cap>{k}</Cap>
          <b className={`${NUM} block text-[13px]`}>{v}</b>
        </div>
      ))}
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <div className="rounded-[14px] border border-dashed border-f-ln2 px-4 py-5 text-center text-[13px] text-f-z">{children}</div>;
}

/** Phone F&O header: logo, TradeLab, Equity | F&O switch. */
export function PhoneTop() {
  return (
    <div className="flex h-[56px] flex-none items-center gap-2.5 px-4" data-testid="phone-top">
      <LogoMark className="h-8 w-8" />
      <b className="text-[18px] tracking-tight">
        Trade<span className="text-f-mu">Lab</span>
      </b>
      <span className="ml-auto">
        <CallBell phone />
      </span>
      <div className="flex overflow-hidden rounded-lg border border-f-ln text-xs font-bold">
        <Link href="/" className="px-3 py-1.5 text-f-z">
          Equity
        </Link>
        <span className="bg-f-am px-3 py-1.5 text-f-on">F&amp;O</span>
      </div>
    </div>
  );
}

const NAV: { label: string; href?: string; icon: React.ReactNode }[] = [
  { label: "Live", href: "/fno", icon: <path d="M3 17l5-6 4 3 8-9" /> },
  {
    label: "Calls",
    href: "/fno/calls",
    icon: (
      <>
        <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
        <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
      </>
    ),
  },
  {
    label: "Sim",
    href: "/fno/sim",
    icon: (
      <>
        <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
        <path d="M3 3v5h5M10 9l5 3-5 3z" />
      </>
    ),
  },
  {
    label: "Strategies",
    href: "/fno/strategies",
    icon: (
      <>
        <path d="M9 3h6M10 3v6L5 19a1 1 0 0 0 .9 1.5h12.2A1 1 0 0 0 19 19l-5-10V3" />
        <path d="M7.5 14h9" />
      </>
    ),
  },
  {
    label: "Paper",
    href: "/fno/paper",
    icon: (
      <>
        <rect x="3" y="6" width="18" height="13" rx="2" />
        <path d="M3 10h18" />
      </>
    ),
  },
  {
    label: "Journal",
    href: "/fno/journal",
    icon: (
      <>
        <path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z" />
        <path d="M9 9h6M9 13h6" />
      </>
    ),
  },
  {
    label: "Data",
    href: "/fno/data",
    icon: (
      <>
        <ellipse cx="12" cy="6" rx="7" ry="3" />
        <path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3" />
      </>
    ),
  },
];

/** F&O sections; the ones still to come are greyed out. */
export function BottomNav({ active }: { active: string }) {
  return (
    <nav className="flex flex-none border-t border-f-ln bg-f-bar pb-[env(safe-area-inset-bottom)]" aria-label="F&O sections">
      {NAV.map((n) => {
        const inner = (
          <>
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
              {n.icon}
            </svg>
            {n.label}
          </>
        );
        const cls = "flex min-w-0 flex-1 flex-col items-center gap-0.5 pb-2.5 pt-2 text-[10px] font-semibold";
        if (!n.href)
          return (
            <span key={n.label} className={`${cls} text-f-z opacity-40`} title="Coming in a later step">
              {inner}
            </span>
          );
        return (
          <Link key={n.label} href={n.href} aria-current={n.label === active ? "page" : undefined} className={`${cls} ${n.label === active ? "text-f-tx" : "text-f-z"}`}>
            {inner}
          </Link>
        );
      })}
    </nav>
  );
}
