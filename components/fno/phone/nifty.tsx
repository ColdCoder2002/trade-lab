"use client";

import { Signed } from "@/components/fno/live/bits";
import { Cap, CandleIcon, IconButton, NUM, PnlBar, TopBar } from "@/components/fno/phone/ui";
import { SimpleChart } from "@/components/instrument/simple-chart";
import type { FnoPaperApi } from "@/hooks/use-fno-paper";
import { f0, f2, pc, sg, type Bar, type LiveSnapshot } from "@/lib/fno/live";
import { openPositions } from "@/lib/fno/paper";
import { dayRange, type PhoneView } from "@/lib/fno/phone";

/** Nifty 50 overview: Groww-style area chart with ranges, today's range and the option numbers. */
export function PhoneNifty({ snap, bars, paper, go, back }: { snap: LiveSnapshot; bars: Bar[]; paper: FnoPaperApi; go: (v: PhoneView) => void; back: () => void }) {
  const r = dayRange(bars);
  const spot = Number(snap.spot.ltp);
  const at = r && r.high > r.low ? Math.min(100, Math.max(0, ((spot - r.low) / (r.high - r.low)) * 100)) : 50;
  const stats: [string, React.ReactNode][] = [
    ["Prev close", f2(snap.spot.prev)],
    ["India VIX", <Signed key="v" value={snap.vix ? Number(snap.vix.change) : null}>{f2(snap.vix?.ltp)}</Signed>],
    ["PCR", snap.pcr ?? "—"],
    ["Max pain", f0(snap.max_pain)],
    ["Support", <span key="s" className="text-f-pe">{f0(snap.support)}</span>],
    ["Resistance", <span key="r" className="text-f-ce">{f0(snap.resistance)}</span>],
  ];
  return (
    <div className="flex h-[calc(100dvh-var(--sim-top,0px))] flex-col overflow-hidden" data-testid="phone-nifty">
      <TopBar
        onBack={back}
        title={<b className="text-[15px]">NIFTY 50</b>}
        right={
          <IconButton label="Pro chart" onClick={() => go({ name: "chart", token: null })}>
            {CandleIcon}
          </IconButton>
        }
      />
      <div className="fno-noscroll min-h-0 flex-1 overflow-y-auto">
        <div className="px-4">
          <div className={`${NUM} text-[30px] font-extrabold tracking-tight`}>{f2(snap.spot.ltp)}</div>
          <Signed value={Number(snap.spot.change)} className="text-[13px] font-semibold">
            {sg(snap.spot.change)} ({pc(snap.spot.change_pct)})
          </Signed>
        </div>
        <div className="mt-2 [&_*]:font-fsans">
          <SimpleChart symbol="NIFTY50" prevClose={snap.spot.prev} onExpand={() => go({ name: "chart", token: null })} />
        </div>
        <div className="px-4 pb-2 pt-4">
          <b className="text-[15px]">Today</b>
          <div className="relative my-2.5 h-1 rounded-full bg-gradient-to-r from-f-dn via-f-ln2 to-f-up">
            <i className="absolute -top-1 h-3 w-[3px] rounded bg-f-tx" style={{ left: `${at}%` }} />
          </div>
          <div className={`${NUM} flex justify-between text-xs`}>
            <span>
              <span className="text-f-z">Low</span> {r ? f2(r.low) : "—"}
            </span>
            <span>
              <span className="text-f-z">High</span> {r ? f2(r.high) : "—"}
            </span>
          </div>
        </div>
        <div className="grid grid-cols-3 overflow-hidden rounded-[14px] border border-f-ln mx-4 mb-4 mt-2">
          {stats.map(([k, v], i) => (
            <div key={k} className={`px-3 py-2.5 ${i % 3 !== 2 ? "border-r" : ""} ${i < 3 ? "border-b" : ""} border-f-ln`}>
              <Cap>{k}</Cap>
              <b className={`${NUM} mt-0.5 block text-[13.5px]`}>{v}</b>
            </div>
          ))}
        </div>
      </div>
      <div className="grid flex-none grid-cols-2 gap-2.5 px-4 pb-2 pt-2.5">
        <button type="button" onClick={() => go({ name: "chart", token: null })} className="rounded-[13px] border border-f-ln2 bg-f-pn py-3 font-extrabold">
          Chart
        </button>
        <button type="button" onClick={() => go({ name: "chain" })} className="rounded-[13px] bg-f-am py-3 font-extrabold text-f-on">
          Option chain
        </button>
      </div>
      <PnlBar pnl={paper.pnl} open={openPositions(paper.paper).length} onOpen={() => go({ name: "home", tab: "positions" })} />
    </div>
  );
}
