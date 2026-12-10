"use client";

import { useEffect, useMemo, useState } from "react";

import { ChartWait, FnoChart } from "@/components/fno/chart/fno-chart";
import { DayPnlCard, NO_TRADES, PnlBadge } from "@/components/fno/desk/day-pnl";
import { DeskChain } from "@/components/fno/desk/chain";
import { FnoTape } from "@/components/fno/desk/fno-tape";
import { NiftyChart } from "@/components/fno/desk/nifty-chart";
import { OiChart } from "@/components/fno/desk/oi-chart";
import { OrderBox, type Action, type OrderTarget } from "@/components/fno/desk/order-box";
import { Signed, StaleBar, TradeButtons, isStale } from "@/components/fno/live/bits";
import { LowerPicker, OptionStats, SnapStats, lowerLine, type LiveProps, type LowerKey } from "@/components/fno/live/desktop";
import { useFnoChart } from "@/hooks/use-fno-live";
import { joinBars, joinPoints } from "@/lib/fno/candles";
import { useSeen } from "@/hooks/use-fno-seen";
import { useSideWidth } from "@/hooks/use-side-width";
import { closeTab, expiryLong, f0, f2, findSide, oiChange, openTab, pc, sideLabel, type ChartTab, type LiveSnapshot, type PrevOi } from "@/lib/fno/live";

/** Desktop F&O page: scrolling strip on top, the Nifty pro chart (plus a tab per opened
 * option), the chain and the day's P&L at the side. The space under the chart is kept for later. */
export function DeskLive({ snap, prevOi, updatedAt, now, live, failed, slowed, onExpiry }: LiveProps) {
  const { seen, add } = useSeen();
  const [tabs, setTabs] = useState<ChartTab[]>([{ kind: "index" }]);
  const [active, setActive] = useState(0);
  const tab = tabs[active] ?? tabs[0];
  const stale = isStale(updatedAt, now, live);
  const pnl = NO_TRADES;
  const side = useSideWidth();
  const [order, setOrder] = useState<OrderTarget | null>(null);
  const [oiOpen, setOiOpen] = usePanelOpen();
  // the desk fills the window; no page scrollbar at the edge
  useEffect(() => {
    const el = document.documentElement;
    el.classList.add("fno-noscroll", "overflow-hidden");
    return () => el.classList.remove("fno-noscroll", "overflow-hidden");
  }, []);

  const open = (t: Extract<ChartTab, { kind: "option" }>) => {
    const r = openTab(tabs, t);
    setTabs(r.tabs);
    setActive(r.active);
    add({ token: t.token, strike: t.strike, side: t.side, expiry: t.expiry });
  };

  return (
    <div className={`flex h-[calc(100dvh-46px)] min-h-0 flex-col ${stale ? "[&_.font-fmono]:opacity-60" : ""}`}>
      <FnoTape snap={snap} seen={seen} onOpen={(s) => open({ kind: "option", ...s })} />
      <StaleBar updatedAt={updatedAt} now={now} live={live} failed={failed} slowed={slowed} />
      <div className="grid min-h-0 flex-1" style={{ gridTemplateColumns: `minmax(0,1fr) 6px ${side.width}px` }}>
        <section className="flex min-h-0 min-w-0 flex-col ">
          {tabs.length > 1 && (
            <div className="flex flex-none items-center gap-1 overflow-x-auto border-b border-f-ln bg-f-bar px-2 py-1 fno-noscroll" role="tablist">
              {tabs.map((t, i) => (
                <TabButton
                  key={t.kind === "index" ? "index" : t.token}
                  t={t}
                  snap={snap}
                  on={i === active}
                  onClick={() => setActive(i)}
                  onClose={() => {
                    const r = closeTab(tabs, active, i);
                    setTabs(r.tabs);
                    setActive(r.active);
                  }}
                />
              ))}
            </div>
          )}
          <div className="relative min-h-0 flex-1">
            {/* the Nifty chart stays mounted, so drawings and the view survive tab switches */}
            <div className={`absolute inset-0 ${tab.kind === "index" ? "" : "invisible"}`}>
              <NiftyChart ltp={snap.spot.ltp} change={snap.spot.change} pct={snap.spot.change_pct} overlay={<PnlBadge pnl={pnl} />} />
            </div>
            {tab.kind === "option" && (
              <div className="absolute inset-0">
                <OptionPane
                  snap={snap}
                  prevOi={prevOi}
                  tab={tab}
                  updatedAt={updatedAt}
                  live={live}
                  onTrade={(action) => setOrder({ token: tab.token, strike: tab.strike, side: tab.side, expiry: tab.expiry, action })}
                />
              </div>
            )}
          </div>
          <div className="flex-none border-t border-f-ln bg-f-pn">
            <button
              type="button"
              aria-expanded={oiOpen}
              onClick={() => setOiOpen(!oiOpen)}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[11px] font-bold uppercase tracking-[.06em] text-f-mu hover:text-f-tx"
            >
              <span className={`transition-transform ${oiOpen ? "rotate-90" : ""}`}>›</span> OI by strike
              <span className="font-normal normal-case tracking-normal text-f-z">calls red, puts green · solid top = added today · dashed = cut today</span>
            </button>
            {oiOpen && (
              <div className="h-[150px] px-2 pb-1">
                <OiChart snap={snap} prevOi={prevOi} />
              </div>
            )}
          </div>
        </section>
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Drag to resize the option chain"
          title="Drag to make the option chain wider or narrower"
          data-testid="side-resize"
          onPointerDown={side.onDrag}
          className="cursor-col-resize bg-f-bar transition-colors hover:bg-f-ln2"
        />
        <aside className="flex min-h-0 min-w-0 flex-col overflow-hidden">
          <SnapStats snap={snap} />
          <div className="flex min-h-0 flex-1 flex-col [&>div]:rounded-none [&>div]:border-0">
            <DeskChain
              snap={snap}
              prevOi={prevOi}
              activeToken={tab.kind === "option" ? tab.token : null}
              onExpiry={onExpiry}
              onTrade={(side, strike, token, action) => setOrder({ token, strike, side, expiry: snap.expiry, action })}
              onPick={(side, strike, token) => open({ kind: "option", token, strike, side, expiry: snap.expiry })}
            />
          </div>
          <DayPnlCard pnl={pnl} />
        </aside>
      </div>
      {order && <OrderBox snap={snap} target={order} onClose={() => setOrder(null)} />}
    </div>
  );
}

function TabButton({ t, snap, on, onClick, onClose }: { t: ChartTab; snap: LiveSnapshot; on: boolean; onClick: () => void; onClose: () => void }) {
  const f = t.kind === "option" ? findSide(snap.rows, t.token) : null;
  return (
    <div
      role="tab"
      aria-selected={on}
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => e.key === "Enter" && onClick()}
      className={`flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-md px-2.5 py-1 text-[13px] ${on ? "bg-f-pn2 text-f-tx shadow-[inset_0_-2px_0_var(--color-f-am)]" : "text-f-mu hover:bg-f-pn2"}`}
    >
      {t.kind === "index" ? (
        <>
          <b>NIFTY 50</b>
          <span className="font-fmono tabular-nums">{f2(snap.spot.ltp)}</span>
        </>
      ) : (
        <>
          <b>
            {f0(t.strike)} <span className={t.side === "ce" ? "text-f-ce" : "text-f-pe"}>{sideLabel(t.side)}</span>
          </b>
          {f && <span className="font-fmono tabular-nums">{f2(f.q.ltp)}</span>}
          {f && <Signed value={Number(f.q.change_pct ?? 0)}>{pc(f.q.change_pct)}</Signed>}
          <button
            type="button"
            aria-label="Close chart"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            className="rounded px-1 text-xs text-f-z hover:bg-f-ln2 hover:text-f-tx"
          >
            ✕
          </button>
        </>
      )}
    </div>
  );
}

/** One option's premium chart with its OI / IV / delta / theta line and the trade bar. */
function OptionPane({
  snap,
  prevOi,
  tab,
  updatedAt,
  live,
  onTrade,
}: {
  snap: LiveSnapshot;
  prevOi: PrevOi | undefined;
  tab: Extract<ChartTab, { kind: "option" }>;
  updatedAt: number;
  live: boolean;
  onTrade: (action: Action) => void;
}) {
  const [lowerKey, setLowerKey] = useState<LowerKey>("oi");
  const [minutes, setMinutes] = useState(5);
  const [asLine, setAsLine] = useState(false);
  const [full, setFull] = useState(false);
  const found = findSide(snap.rows, tab.token);
  const ch = useFnoChart(tab.token, found ? Number(found.q.ltp) : undefined, updatedAt, live);
  const lower = useMemo(() => {
    const l = lowerLine(ch.data, lowerKey);
    return l ? { ...l, points: joinPoints(l.points, minutes) } : null;
  }, [ch.data, lowerKey, minutes]);
  const bars = useMemo(() => joinBars(ch.bars, minutes), [ch.bars, minutes]);
  const tf = TFS.find((t) => t.m === minutes)?.label ?? "5m";

  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setFull(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [full]);

  const btn = (on: boolean) => `rounded-md px-2 py-1 text-[13px] transition-colors ${on ? "bg-f-pn2 font-semibold text-f-tx" : "text-f-mu hover:bg-f-pn2 hover:text-f-tx"}`;
  return (
    <div className={full ? "fixed inset-0 z-[80] flex flex-col bg-f-bg" : "flex h-full min-h-0 flex-col"} data-testid="option-pane">
      <div className="fno-noscroll flex flex-none items-center gap-1 overflow-x-auto border-b border-f-ln px-3 py-1.5">
        <b className="mr-1 shrink-0 text-sm">
          NIFTY {f0(tab.strike)} <span className={tab.side === "ce" ? "text-f-ce" : "text-f-pe"}>{sideLabel(tab.side)}</span>
        </b>
        <span className="mr-2 shrink-0 text-xs text-f-mu">{expiryLong(snap.expiries.find((e) => e.date === tab.expiry) ?? { date: tab.expiry, days: 0, monthly: false })}</span>
        <span className="mx-1 h-5 w-px shrink-0 bg-f-ln" />
        {TFS.map((t) => (
          <button key={t.m} type="button" aria-pressed={minutes === t.m} onClick={() => setMinutes(t.m)} className={btn(minutes === t.m)}>
            {t.label}
          </button>
        ))}
        <span className="mx-1 h-5 w-px shrink-0 bg-f-ln" />
        <button type="button" aria-pressed={!asLine} title="Candles" aria-label="Candles" onClick={() => setAsLine(false)} className={btn(!asLine)}>
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden>
            <path d="M7 3h1v3h2v10H8v5H7v-5H5V6h2zM16 5h1v4h2v8h-2v4h-1v-4h-2V9h2z" />
          </svg>
        </button>
        <button type="button" aria-pressed={asLine} title="Line" aria-label="Line" onClick={() => setAsLine(true)} className={btn(asLine)}>
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
            <path d="m3 17 6-6 4 4 8-8" />
          </svg>
        </button>
        <span className="ml-auto" />
        <LowerPicker value={lowerKey} onChange={setLowerKey} />
        <button
          type="button"
          onClick={() => setFull(!full)}
          title={full ? "Exit full screen (Esc)" : "Full screen"}
          aria-label={full ? "Exit full screen" : "Full screen"}
          aria-pressed={full}
          className="ml-1 grid h-8 w-8 shrink-0 place-items-center rounded-md text-f-mu hover:bg-f-pn2 hover:text-f-tx"
        >
          <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
            {full ? <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /> : <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />}
          </svg>
        </button>
      </div>
      <div className="relative min-h-0 flex-1 p-1.5">
        {ch.error && !ch.data ? (
          <p className="mt-16 text-center text-sm text-red-400">{(ch.error as Error).message}</p>
        ) : (
          <FnoChart key={`${tab.token}-${minutes}`} bars={bars} name={`${f0(tab.strike)} ${sideLabel(tab.side)}`} digits={2} lower={lower} tf={tf} asLine={asLine} />
        )}
        {!ch.data && !ch.error && <ChartWait />}
        {found && (
          <div className="pointer-events-none absolute left-4 top-8 z-10">
            <OptionStats q={found.q} oi={oiChange(found.q, prevOi)} />
          </div>
        )}
      </div>
      <div className="flex flex-none items-center gap-2.5 border-t border-f-ln px-3 py-2">
        <span className="font-fmono text-[13px] tabular-nums">1 lot · {snap.lot_size}</span>
        {found && <span className="font-fmono text-xs tabular-nums text-f-mu">≈ ₹{f0(Number(found.q.ltp) * snap.lot_size)}</span>}
        <span className="ml-auto" />
        <TradeButtons onBuy={() => onTrade("buy")} onSell={() => onTrade("sell")} />
      </div>
    </div>
  );
}

const TFS = [
  { m: 5, label: "5m" },
  { m: 15, label: "15m" },
  { m: 30, label: "30m" },
  { m: 60, label: "1h" },
];

const OI_PANEL_KEY = "tl.fno.oipanel.v1";

/** Whether the OI chart under the price chart is open; kept between visits. */
function usePanelOpen(): [boolean, (v: boolean) => void] {
  const [open, setOpen] = useState(true);
  useEffect(() => {
    let saved = true;
    try {
      saved = localStorage.getItem(OI_PANEL_KEY) !== "0";
    } catch {}
    const raf = requestAnimationFrame(() => setOpen(saved));
    return () => cancelAnimationFrame(raf);
  }, []);
  const set = (v: boolean) => {
    setOpen(v);
    try {
      localStorage.setItem(OI_PANEL_KEY, v ? "1" : "0");
    } catch {}
  };
  return [open, set];
}
