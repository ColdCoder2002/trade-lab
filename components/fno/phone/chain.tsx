"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { Chevron, Flash, Signed, StaleBar } from "@/components/fno/live/bits";
import type { LiveProps } from "@/components/fno/live/desktop";
import { OptionSheet } from "@/components/fno/phone/option-sheet";
import { Cap, CandleIcon, IconButton, NUM, PnlBar, Sheet, TopBar } from "@/components/fno/phone/ui";
import {
  compact,
  expiryLabel,
  f0,
  f2,
  fixed,
  itm,
  maxOi,
  oiChange,
  pc,
  sg,
  spotIndex,
  type ChainRow,
  type OptionSide,
  type PrevOi,
  type Side,
} from "@/lib/fno/live";
import { openPositions } from "@/lib/fno/paper";
import { PHONE_COLUMNS, PHONE_COLUMNS_KEY, parsePhoneColumns, togglePhoneColumn, type PhoneColumn, type PhoneView } from "@/lib/fno/phone";

const ROW = 54;
const COL_W = 76;

/** One cell of the chain for a column. */
function Cell({ k, q, prev, max, s }: { k: PhoneColumn; q: OptionSide; prev: PrevOi | undefined; max: number; s: Side }) {
  switch (k) {
    case "ltp":
      return (
        <>
          <Flash value={Number(q.ltp)} className="text-[14px] font-bold text-f-tx">
            {f2(q.ltp)}
          </Flash>
          <Signed value={Number(q.change_pct ?? 0)} className="mt-px text-[10.5px] font-semibold">
            {Number(q.change_pct ?? 0) >= 0 ? "▲" : "▼"} {pc(q.change_pct).replace(/^[+−-]/, "")}
          </Signed>
        </>
      );
    case "oi":
      return (
        <>
          <span className={NUM}>{compact(q.oi)}</span>
          <i className={`mt-1 block h-[3px] rounded-sm ${s === "ce" ? "bg-f-ce" : "bg-f-pe"}`} style={{ width: `${Math.max(4, (q.oi / max) * 56)}px` }} />
        </>
      );
    case "chg": {
      const c = oiChange(q, prev);
      return c ? (
        <>
          <Signed value={c.chg} className="text-[12.5px]">
            {pc(c.pct)}
          </Signed>
          <span className={`${NUM} text-[10px] text-f-z`}>{(c.chg >= 0 ? "+" : "") + compact(c.chg)}</span>
        </>
      ) : (
        <span className="text-f-z">—</span>
      );
    }
    case "vol":
      return <span className={NUM}>{compact(q.volume)}</span>;
    case "iv":
      return <span className={NUM}>{fixed(q.iv, 1)}</span>;
    case "delta":
      return <span className={NUM}>{fixed(q.delta, 2)}</span>;
    case "theta":
      return <span className={NUM}>{fixed(q.theta, 1)}</span>;
    case "gamma":
      return <span className={NUM}>{fixed(q.gamma, 4)}</span>;
    case "vega":
      return <span className={NUM}>{fixed(q.vega, 2)}</span>;
  }
}

type SheetKind = "exp" | "cols" | null;

/** Groww-style chain: strikes fixed in the middle, call columns scroll left and put columns
 * right, in step. Tapping a price opens the contract sheet. */
export function PhoneChain({ snap, prevOi, updatedAt, now, live, failed, slowed, onExpiry, paper, go, back }: LiveProps & { go: (v: PhoneView) => void; back: () => void }) {
  const [sheet, setSheet] = useState<SheetKind>(null);
  const [pick, setPick] = useState<{ row: ChainRow; side: Side } | null>(null);
  const [cols, setCols] = useState<PhoneColumn[]>(() => parsePhoneColumns(null));
  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(PHONE_COLUMNS_KEY);
    } catch {}
    const raf = requestAnimationFrame(() => setCols(parsePhoneColumns(saved)));
    return () => cancelAnimationFrame(raf);
  }, []);
  const toggle = (k: PhoneColumn) => {
    const next = togglePhoneColumn(cols, k);
    setCols(next);
    try {
      localStorage.setItem(PHONE_COLUMNS_KEY, JSON.stringify(next));
    } catch {}
  };
  const label = (k: PhoneColumn) => PHONE_COLUMNS.find((c) => c.key === k)?.label ?? k;
  const left = [...cols].reverse();
  const spot = Number(snap.spot.ltp);
  const at = spotIndex(snap.rows, spot);
  const max = maxOi(snap.rows) || 1;

  const body = useRef<HTMLDivElement>(null);
  const bL = useRef<HTMLDivElement>(null);
  const bR = useRef<HTMLDivElement>(null);
  const hL = useRef<HTMLDivElement>(null);
  const hR = useRef<HTMLDivElement>(null);
  const centred = useRef(false);

  // calls scroll left, puts scroll right, in step
  const maxL = () => (bL.current ? bL.current.scrollWidth - bL.current.clientWidth : 0);
  const put = (el: HTMLDivElement | null, v: number) => {
    if (el && Math.abs(el.scrollLeft - v) > 0.5) el.scrollLeft = v;
  };
  const onL = () => {
    if (!bL.current) return;
    put(hL.current, bL.current.scrollLeft);
    put(bR.current, maxL() - bL.current.scrollLeft);
    put(hR.current, maxL() - bL.current.scrollLeft);
  };
  const onR = () => {
    if (!bR.current) return;
    put(hR.current, bR.current.scrollLeft);
    put(bL.current, maxL() - bR.current.scrollLeft);
    put(hL.current, maxL() - bR.current.scrollLeft);
  };
  useLayoutEffect(() => {
    put(bL.current, maxL());
    put(hL.current, maxL());
    put(bR.current, 0);
    put(hR.current, 0);
  }, [cols.length]);
  useEffect(() => {
    if (centred.current || !body.current || !snap.rows.length) return;
    centred.current = true;
    body.current.scrollTop = at * ROW - body.current.clientHeight / 2;
  }, [at, snap.rows.length]);

  const side = (s: Side, list: PhoneColumn[], r: ChainRow) => {
    const q = r[s];
    const shade = itm(s, r.strike, spot) ? "bg-f-tx/[.035]" : "";
    return list.map((k) => (
      <div
        key={k}
        role={q ? "button" : undefined}
        data-testid={k === "ltp" ? `ph-${s}-${Number(r.strike)}` : undefined}
        onClick={() => q && setPick({ row: r, side: s })}
        className={`flex h-[54px] flex-none flex-col justify-center border-b border-f-ln px-2 text-[12.5px] text-f-mu ${s === "ce" ? "items-start" : "items-end"} ${shade}`}
        style={{ width: COL_W }}
      >
        {q ? <Cell k={k} q={q} prev={prevOi} max={max} s={s} /> : <span className="text-f-z">—</span>}
      </div>
    ));
  };
  const head = (list: PhoneColumn[], s: Side) =>
    list.map((k) => (
      <div
        key={k}
        className={`flex-none whitespace-nowrap px-2 py-2 text-[10.5px] font-semibold uppercase tracking-[.06em] text-f-z ${s === "ce" ? "text-left" : "text-right"}`}
        style={{ width: COL_W }}
      >
        {label(k)}
      </div>
    ));
  const grid = { gridTemplateColumns: "minmax(0,1fr) 96px minmax(0,1fr)" };

  return (
    <div className="flex h-[calc(100dvh-var(--sim-top,0px))] flex-col overflow-hidden" data-testid="phone-chain">
      <TopBar
        onBack={back}
        title={
          <span className="flex items-baseline gap-2">
            <b className="text-[17px]">NIFTY 50</b>
            <Flash value={spot} className="text-[13px] font-semibold text-f-mu">
              {f2(snap.spot.ltp)}
            </Flash>
          </span>
        }
        right={
          <>
            <IconButton label="Nifty chart" onClick={() => go({ name: "chart", token: null })}>
              {CandleIcon}
            </IconButton>
            <IconButton label="Columns" onClick={() => setSheet("cols")}>
              <path d="M4 6h16M4 12h16M4 18h16" />
              <circle cx="9" cy="6" r="2" fill="var(--color-f-bg)" />
              <circle cx="15" cy="12" r="2" fill="var(--color-f-bg)" />
              <circle cx="8" cy="18" r="2" fill="var(--color-f-bg)" />
            </IconButton>
          </>
        }
      />
      <div className={`${NUM} flex flex-none items-center gap-3.5 border-b border-f-ln px-4 pb-2 text-[11.5px] text-f-z`}>
        <span>
          PCR <b className="font-semibold text-f-tx">{snap.pcr ?? "—"}</b>
        </span>
        <span>
          Support <b className="font-semibold text-f-pe">{f0(snap.support)}</b>
        </span>
        <span>
          Resist. <b className="font-semibold text-f-ce">{f0(snap.resistance)}</b>
        </span>
        <span className="ml-auto">{snap.time_ist}</span>
      </div>
      <StaleBar updatedAt={updatedAt} now={now} live={live} failed={failed} slowed={slowed} />

      <div className="grid flex-none border-b border-f-ln" style={grid}>
        <div ref={hL} className="overflow-hidden">
          <div className="flex w-max min-w-full justify-end">{head(left, "ce")}</div>
        </div>
        <button
          type="button"
          onClick={() => setSheet("exp")}
          aria-label="Expiry"
          className="flex items-center justify-center gap-1 border-x border-f-ln bg-f-pn text-[13px] font-bold"
        >
          {expiryLabel(snap.expiry)} <Chevron />
        </button>
        <div ref={hR} className="overflow-hidden">
          <div className="flex w-max min-w-full">{head(cols, "pe")}</div>
        </div>
      </div>

      <div ref={body} className="fno-noscroll relative min-h-0 flex-1 overflow-y-auto">
        <div className="relative grid" style={grid}>
          <div ref={bL} onScroll={onL} className="fno-noscroll overflow-x-auto" data-testid="calls-scroll">
            <div className="w-max min-w-full">
              {snap.rows.map((r) => (
                <div key={r.strike} className="flex justify-end">
                  {side("ce", left, r)}
                </div>
              ))}
            </div>
          </div>
          <div className="border-x border-f-ln bg-f-pn">
            {snap.rows.map((r) => {
              const atm = snap.atm !== null && Number(r.strike) === Number(snap.atm);
              const tag =
                Number(r.strike) === Number(snap.resistance) ? (
                  <span className="mt-0.5 text-[9px] font-bold text-f-ce">Resistance</span>
                ) : Number(r.strike) === Number(snap.support) ? (
                  <span className="mt-0.5 text-[9px] font-bold text-f-pe">Support</span>
                ) : null;
              return (
                <div key={r.strike} className={`flex h-[54px] flex-col items-center justify-center border-b border-f-ln ${atm ? "bg-f-pn2" : ""}`} data-testid={atm ? "atm-strike" : undefined}>
                  <b className={`${NUM} text-[13.5px]`}>{f0(r.strike)}</b>
                  <div className="mt-1 flex h-[3px] w-full items-center justify-center gap-px">
                    <i className="h-[2.5px] rounded-sm bg-f-ce transition-[width] duration-500" style={{ width: `${((r.ce?.oi ?? 0) / max) * 40}%` }} />
                    <i className="h-[2.5px] rounded-sm bg-f-pe transition-[width] duration-500" style={{ width: `${((r.pe?.oi ?? 0) / max) * 40}%` }} />
                  </div>
                  {tag}
                </div>
              );
            })}
          </div>
          <div ref={bR} onScroll={onR} className="fno-noscroll overflow-x-auto" data-testid="puts-scroll">
            <div className="w-max min-w-full">
              {snap.rows.map((r) => (
                <div key={r.strike} className="flex">
                  {side("pe", cols, r)}
                </div>
              ))}
            </div>
          </div>
          <div className="pointer-events-none absolute inset-x-0 z-[3] border-t border-f-am transition-[top] duration-500" style={{ top: at * ROW }}>
            <span className={`${NUM} absolute left-1/2 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full bg-f-am px-2.5 py-0.5 text-[11px] font-bold text-f-on`}>
              {f2(snap.spot.ltp)} &nbsp;{sg(snap.spot.change)} ({pc(snap.spot.change_pct)})
            </span>
          </div>
        </div>
      </div>
      <PnlBar pnl={paper.pnl} open={openPositions(paper.paper).length} onOpen={() => go({ name: "home", tab: "positions" })} />

      <Sheet open={sheet === "exp"} onClose={() => setSheet(null)} label="Expiry">
        <Cap>Expiry</Cap>
        {snap.expiries.map((e) => (
          <button
            key={e.date}
            type="button"
            onClick={() => {
              onExpiry(e.date);
              setSheet(null);
            }}
            className="flex w-full items-center justify-between border-b border-f-ln px-1 py-3 font-semibold"
          >
            <span>
              {expiryLabel(e.date)} {e.date.slice(0, 4)} {e.date === snap.expiry && "✓"}
            </span>
            <span className="text-xs text-f-z">
              {e.monthly ? "Monthly" : "Weekly"} · {e.days} days
            </span>
          </button>
        ))}
      </Sheet>
      <Sheet open={sheet === "cols"} onClose={() => setSheet(null)} label="Columns">
        <Cap>Columns</Cap>
        {PHONE_COLUMNS.filter((c) => c.key !== "ltp").map((c) => {
          const on = cols.includes(c.key);
          return (
            <button
              key={c.key}
              type="button"
              role="switch"
              aria-checked={on}
              onClick={() => toggle(c.key)}
              className="flex w-full items-center justify-between border-b border-f-ln px-1 py-3 font-semibold"
            >
              <span>{c.label}</span>
              <span className={`relative h-[21px] w-[36px] rounded-full transition-colors ${on ? "bg-f-am" : "bg-f-ln2"}`}>
                <span className={`absolute top-[2.5px] h-4 w-4 rounded-full transition-[left] ${on ? "left-[17.5px] bg-f-on" : "left-[2.5px] bg-f-z"}`} />
              </span>
            </button>
          );
        })}
      </Sheet>
      <OptionSheet snap={snap} pick={pick} onClose={() => setPick(null)} go={go} updatedAt={updatedAt} live={live} prevOi={prevOi} />
    </div>
  );
}
