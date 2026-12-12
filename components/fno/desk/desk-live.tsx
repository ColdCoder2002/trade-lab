"use client";

import { useEffect, useState } from "react";

import { OptionPane } from "@/components/fno/chart/option-pane";
import { DayPnlCard, PnlBadge } from "@/components/fno/desk/day-pnl";
import { DeskChain } from "@/components/fno/desk/chain";
import { FnoTape } from "@/components/fno/desk/fno-tape";
import { NiftyChart } from "@/components/fno/desk/nifty-chart";
import { OiChart } from "@/components/fno/desk/oi-chart";
import { OrderBox, type OrderTarget } from "@/components/fno/desk/order-box";
import { PaperPanel } from "@/components/fno/desk/paper-panel";
import { Signed, StaleBar, isStale } from "@/components/fno/live/bits";
import { SnapStats, type LiveProps } from "@/components/fno/live/desktop";
import { useSeen } from "@/hooks/use-fno-seen";
import { useSideWidth } from "@/hooks/use-side-width";
import { closeTab, f0, f2, findSide, openTab, pc, sideLabel, type ChartTab, type LiveSnapshot } from "@/lib/fno/live";
import { levelContext } from "@/lib/fno/levels";
import { positionLevels, tradeMarks } from "@/lib/fno/marks";

/** Desktop F&O page: scrolling strip on top, the Nifty pro chart (plus a tab per opened
 * option), the chain and the day's P&L at the side. The space under the chart is kept for later. */
export function DeskLive({ snap, prevOi, updatedAt, now, live, failed, slowed, onExpiry, paper, top = 46 }: LiveProps & { /** px above the desk (bars) */ top?: number }) {
  const { seen, add } = useSeen();
  const [tabs, setTabs] = useState<ChartTab[]>([{ kind: "index" }]);
  const [active, setActive] = useState(0);
  const tab = tabs[active] ?? tabs[0];
  const stale = isStale(updatedAt, now, live);
  const pnl = paper.pnl;
  const side = useSideWidth();
  const [order, setOrderState] = useState<OrderTarget | null>(null);
  const setOrder = (o: OrderTarget | null) => {
    paper.place.reset();
    setOrderState(o);
  };
  const [oiOpen, setOiOpen] = usePanelOpen();
  const [chainOpen, setChainOpen] = usePanelOpen(CHAIN_PANEL_KEY);
  const [paperOpen, setPaperOpen] = usePanelOpen(PAPER_PANEL_KEY);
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
    <div style={{ height: `calc(100dvh - ${top}px)` }} className={`flex min-h-0 flex-col ${stale ? "[&_.font-fmono]:opacity-60" : ""}`}>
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
              <NiftyChart ltp={snap.spot.ltp} change={snap.spot.change} pct={snap.spot.change_pct} overlay={<PnlBadge pnl={pnl} />} marks={tradeMarks(paper.paper?.marks)} context={levelContext(snap, live)} />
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
                  marks={tradeMarks(paper.paper?.marks, tab.token)}
                  levels={positionLevels(paper.paper, tab.token)}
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
          <PanelHead label="Option chain" open={chainOpen} onToggle={() => setChainOpen(!chainOpen)} />
          {chainOpen && (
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
          )}
          <PaperPanel
            open={paperOpen}
            onToggle={() => setPaperOpen(!paperOpen)}
            full={!chainOpen}
            paper={paper}
            onOpen={(p) => open({ kind: "option", token: p.token, strike: p.strike, side: p.opt === "CE" ? "ce" : "pe", expiry: p.expiry })}
          />
          {/* stays at the bottom when both panels are folded */}
          <div className="mt-auto flex-none">
            <DayPnlCard pnl={pnl} />
          </div>
        </aside>
      </div>
      {order && <OrderBox snap={snap} target={order} paper={paper} onClose={() => setOrder(null)} />}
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

const OI_PANEL_KEY = "tl.fno.oipanel.v1";
const CHAIN_PANEL_KEY = "tl.fno.chainpanel.v1";
const PAPER_PANEL_KEY = "tl.fno.paperpanel.v1";

/** Whether a collapsible panel is open; kept between visits. */
function usePanelOpen(key = OI_PANEL_KEY): [boolean, (v: boolean) => void] {
  const [open, setOpen] = useState(true);
  useEffect(() => {
    let saved = true;
    try {
      saved = localStorage.getItem(key) !== "0";
    } catch {}
    const raf = requestAnimationFrame(() => setOpen(saved));
    return () => cancelAnimationFrame(raf);
  }, [key]);
  const set = (v: boolean) => {
    setOpen(v);
    try {
      localStorage.setItem(key, v ? "1" : "0");
    } catch {}
  };
  return [open, set];
}

/** Header of a side panel that folds away, so the other one gets the room. */
function PanelHead({ label, open, onToggle }: { label: string; open: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      className="flex w-full flex-none items-center gap-2 border-t border-f-ln bg-f-pn px-3 py-1.5 text-left text-[11px] font-bold uppercase tracking-[.06em] text-f-mu hover:text-f-tx"
    >
      <span className={`inline-block transition-transform ${open ? "rotate-90" : ""}`}>›</span>
      <span className="px-1.5 py-0.5">{label}</span>
    </button>
  );
}
