"use client";

import { useState } from "react";

import { OptionPane } from "@/components/fno/chart/option-pane";
import { NiftyChart } from "@/components/fno/desk/nifty-chart";
import { Signed, StaleBar } from "@/components/fno/live/bits";
import type { LiveProps } from "@/components/fno/live/desktop";
import { PickSheet, TradePair } from "@/components/fno/phone/option-sheet";
import { NUM, Pill, TopBar, contractName, pnlText, pnlTone } from "@/components/fno/phone/ui";
import { f2, findSide, pc, sg, type Side } from "@/lib/fno/live";
import { levelContext } from "@/lib/fno/levels";
import { positionLevels, tradeMarks } from "@/lib/fno/marks";
import { openPositions } from "@/lib/fno/paper";
import type { PhoneView } from "@/lib/fno/phone";

type Nav = { go: (v: PhoneView) => void; back: () => void };

/** The Nifty pro chart (drawing tools, indicators, timeframes) with Buy CE / Buy PE under it. */
export function PhoneNiftyChart({ snap, updatedAt, now, live, failed, slowed, paper, go, back }: LiveProps & Nav) {
  const [pick, setPick] = useState<Side | null>(null);
  const pnl = paper.pnl;
  const open = openPositions(paper.paper).length;
  return (
    <div className="flex h-[calc(100dvh-var(--sim-top,0px))] flex-col overflow-hidden" data-testid="phone-nifty-chart">
      <TopBar
        onBack={back}
        title={
          <>
            <b className="block text-[15px]">NIFTY 50</b>
            <span className={`${NUM} text-xs font-semibold`}>
              {f2(snap.spot.ltp)}{" "}
              <Signed value={Number(snap.spot.change)}>
                {sg(snap.spot.change)} ({pc(snap.spot.change_pct)})
              </Signed>
            </span>
          </>
        }
        right={
          <span className="mr-2">
            <Pill onClick={() => go({ name: "chain" })}>Chain</Pill>
          </span>
        }
      />
      <StaleBar updatedAt={updatedAt} now={now} live={live} failed={failed} slowed={slowed} />
      <div className="min-h-0 flex-1 border-t border-f-ln">
        <NiftyChart ltp={snap.spot.ltp} change={snap.spot.change} pct={snap.spot.change_pct} marks={tradeMarks(paper.paper?.marks)} context={levelContext(snap, live)} />
      </div>
      <div className="flex-none border-t border-f-ln px-4 pb-3 pt-2">
        <button type="button" onClick={() => go({ name: "home", tab: "positions" })} className="flex w-full items-center gap-2 text-left">
          <span className="text-[10.5px] font-semibold uppercase tracking-[.08em] text-f-z">{pnl.title}</span>
          <b className={`${NUM} ${pnlTone(pnl.total)}`}>{pnlText(pnl.total)}</b>
          <span className="ml-auto text-[13px] font-semibold text-f-z">{open} open ›</span>
        </button>
        <TradePair onSell={() => setPick("pe")} onBuy={() => setPick("ce")} sellLabel="▼ Buy PE" buyLabel="▲ Buy CE" />
      </div>
      <PickSheet snap={snap} side={pick} onClose={() => setPick(null)} go={go} />
    </div>
  );
}

/** One option's chart (candles, OI / IV / delta / theta line) with Sell / Buy under it. */
export function PhoneOptionChart({ snap, prevOi, updatedAt, now, live, failed, slowed, paper, token, go, back }: LiveProps & Nav & { token: string }) {
  const found = findSide(snap.rows, token);
  if (!found) return <Gone back={back} />;
  const { row, side, q } = found;
  return (
    <div className="flex h-[calc(100dvh-var(--sim-top,0px))] flex-col overflow-hidden" data-testid="phone-option-chart">
      <TopBar
        onBack={back}
        title={
          <>
            <b className="block truncate text-[15px]">{contractName(snap.expiry, row.strike, side)}</b>
            <span className={`${NUM} text-xs font-semibold`}>
              ₹{f2(q.ltp)} <Signed value={Number(q.change_pct ?? 0)}>{pc(q.change_pct)}</Signed>
            </span>
          </>
        }
        right={
          <span className="mr-2">
            <Pill onClick={() => go({ name: "chart", token: null })}>NIFTY</Pill>
          </span>
        }
      />
      <StaleBar updatedAt={updatedAt} now={now} live={live} failed={failed} slowed={slowed} />
      <div className="min-h-0 flex-1 border-t border-f-ln">
        <OptionPane
          snap={snap}
          prevOi={prevOi}
          tab={{ kind: "option", token, strike: row.strike, side, expiry: snap.expiry }}
          updatedAt={updatedAt}
          live={live}
          onTrade={() => {}}
          bar={false}
          marks={tradeMarks(paper.paper?.marks, token)}
          levels={positionLevels(paper.paper, token)}
        />
      </div>
      <div className="flex-none border-t border-f-ln px-4 pb-3 pt-0.5">
        <TradePair onSell={() => go({ name: "order", token, action: "sell" })} onBuy={() => go({ name: "order", token, action: "buy" })} />
      </div>
    </div>
  );
}

export function Gone({ back }: { back: () => void }) {
  return (
    <div className="flex h-[calc(100dvh-var(--sim-top,0px))] flex-col items-center justify-center gap-4 px-6 text-center text-sm text-f-mu">
      This strike is no longer in the live window around the price.
      <button type="button" onClick={back} className="rounded-lg bg-f-am px-4 py-2 font-semibold text-f-on">
        Back
      </button>
    </div>
  );
}
