"use client";

import { useState } from "react";

import { Signed } from "@/components/fno/live/bits";
import { Cap, CandleIcon, NUM, Sheet, Spark, contractName } from "@/components/fno/phone/ui";
import { useFnoChart } from "@/hooks/use-fno-live";
import { compact, expiryLabel, f0, f2, fixed, oiChange, pc, type ChainRow, type LiveSnapshot, type PrevOi, type Side } from "@/lib/fno/live";
import { moneyness, nearStrikes, type PhoneView } from "@/lib/fno/phone";

/** Contract sheet from a chain tap: price, mini chart, OI / IV / Greeks, chart links, Sell / Buy. */
export function OptionSheet({
  snap,
  pick,
  onClose,
  go,
  updatedAt,
  live,
  prevOi,
}: {
  snap: LiveSnapshot;
  pick: { row: ChainRow; side: Side } | null;
  onClose: () => void;
  go: (v: PhoneView) => void;
  updatedAt: number;
  live: boolean;
  prevOi: PrevOi | undefined;
}) {
  const q = pick ? pick.row[pick.side] : null;
  return (
    <Sheet open={!!pick && !!q} onClose={onClose} label="Contract">
      {pick && q && <OptionBody snap={snap} row={pick.row} side={pick.side} go={go} updatedAt={updatedAt} live={live} prevOi={prevOi} />}
    </Sheet>
  );
}

function OptionBody({
  snap,
  row,
  side,
  go,
  updatedAt,
  live,
  prevOi,
}: {
  snap: LiveSnapshot;
  row: ChainRow;
  side: Side;
  go: (v: PhoneView) => void;
  updatedAt: number;
  live: boolean;
  prevOi: PrevOi | undefined;
}) {
  const q = row[side];
  const ch = useFnoChart(q?.token, q ? Number(q.ltp) : undefined, updatedAt, live);
  if (!q) return null;
  const name = contractName(snap.expiry, row.strike, side);
  const oi = oiChange(q, prevOi);
  const stat = (k: string, v: React.ReactNode) => (
    <span>
      {k} <b className="text-f-tx">{v}</b>
    </span>
  );
  return (
    <div data-testid="option-sheet">
      <button type="button" onClick={() => go({ name: "chart", token: q.token })} className="w-full rounded-[14px] border border-f-ln bg-f-bg p-3.5 text-left">
        <div className="flex items-start justify-between gap-3">
          <b className="text-[15px]">{name} ›</b>
          <div className="text-right">
            <b className={`${NUM} block text-base`}>₹{f2(q.ltp)}</b>
            <Signed value={Number(q.change_pct ?? 0)} className="text-[11.5px] font-semibold">
              {pc(q.change_pct)}
            </Signed>
          </div>
        </div>
        <div className="-mx-3.5 mt-2.5">
          <Spark bars={ch.bars} w={340} h={64} />
        </div>
        <div className={`${NUM} mt-2 flex justify-between text-[11.5px] text-f-z`}>
          {stat("OI", <>{compact(q.oi)}{oi && <Signed value={oi.chg} className="ml-1">{pc(oi.pct)}</Signed>}</>)}
          {stat("IV", fixed(q.iv, 1))}
          {stat("Δ", fixed(q.delta, 2))}
          {stat("Θ", fixed(q.theta, 1))}
        </div>
      </button>
      {[
        { label: `${name} chart`, v: { name: "chart", token: q.token } as PhoneView },
        { label: "NIFTY chart", v: { name: "chart", token: null } as PhoneView },
      ].map((l) => (
        <button key={l.label} type="button" onClick={() => go(l.v)} className="flex w-full items-center gap-3 border-b border-f-ln px-0.5 py-3.5 text-left font-medium">
          <svg viewBox="0 0 24 24" className="h-[18px] w-[18px] text-f-mu" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
            {CandleIcon}
          </svg>
          {l.label}
        </button>
      ))}
      <TradePair onSell={() => go({ name: "order", token: q.token, action: "sell" })} onBuy={() => go({ name: "order", token: q.token, action: "buy" })} />
    </div>
  );
}

export function TradePair({ onSell, onBuy, buyLabel = "Buy", sellLabel = "Sell" }: { onSell: () => void; onBuy: () => void; buyLabel?: React.ReactNode; sellLabel?: React.ReactNode }) {
  return (
    <div className="mt-3.5 grid grid-cols-2 gap-2.5">
      <button type="button" onClick={onSell} className="rounded-[13px] bg-f-dn py-3 text-[15px] font-extrabold text-white">
        {sellLabel}
      </button>
      <button type="button" onClick={onBuy} className="rounded-[13px] bg-f-up py-3 text-[15px] font-extrabold text-black">
        {buyLabel}
      </button>
    </div>
  );
}

/** From the Nifty chart: pick call or put and a strike near the price, then Buy / Sell. */
export function PickSheet({ snap, side, onClose, go }: { snap: LiveSnapshot; side: Side | null; onClose: () => void; go: (v: PhoneView) => void }) {
  return (
    <Sheet open={side !== null} onClose={onClose} label="Trade Nifty">
      {side && <PickBody snap={snap} start={side} go={go} />}
    </Sheet>
  );
}

function PickBody({ snap, start, go }: { snap: LiveSnapshot; start: Side; go: (v: PhoneView) => void }) {
  const [side, setSide] = useState<Side>(start);
  const rows = nearStrikes(snap.rows, snap.atm, 2);
  const [strike, setStrike] = useState(snap.atm ?? rows[Math.floor(rows.length / 2)]?.strike ?? "");
  const row = rows.find((r) => r.strike === strike) ?? rows[0];
  const q = row?.[side];
  const spot = Number(snap.spot.ltp);
  return (
    <div data-testid="pick-sheet">
      <div className="flex items-center justify-between">
        <b className="text-base">Trade NIFTY</b>
        <Cap>{expiryLabel(snap.expiry)} expiry</Cap>
      </div>
      <div className="my-3 grid grid-cols-2 gap-1 rounded-[14px] border border-f-ln bg-f-pn2 p-1">
        {(["ce", "pe"] as const).map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={side === s}
            onClick={() => setSide(s)}
            className={`rounded-[10px] py-2.5 text-[13.5px] font-extrabold ${side === s ? (s === "ce" ? "bg-f-up text-black" : "bg-f-dn text-white") : "text-f-z"}`}
          >
            {s === "ce" ? "▲ Call · bullish" : "▼ Put · bearish"}
          </button>
        ))}
      </div>
      <Cap>Strike</Cap>
      <div className="mt-1.5 grid grid-cols-5 gap-1.5">
        {rows.map((r) => {
          const p = r[side];
          return (
            <button
              key={r.strike}
              type="button"
              aria-pressed={r.strike === row?.strike}
              onClick={() => setStrike(r.strike)}
              className={`flex flex-col items-center gap-0.5 rounded-xl border py-2 ${r.strike === row?.strike ? "border-f-am bg-f-pn2" : "border-f-ln2 bg-f-bg"}`}
            >
              <b className={`${NUM} text-[12.5px]`}>{f0(r.strike)}</b>
              <span className={`${NUM} text-[11px] text-f-mu`}>{p ? `₹${f2(p.ltp)}` : "—"}</span>
              <span className="text-[9px] font-bold tracking-[.05em] text-f-z">{moneyness(side, r.strike, snap.atm, spot)}</span>
            </button>
          );
        })}
      </div>
      {q && row && (
        <TradePair
          onSell={() => go({ name: "order", token: q.token, action: "sell" })}
          onBuy={() => go({ name: "order", token: q.token, action: "buy" })}
          buyLabel={`Buy ${f0(row.strike)} ${side === "ce" ? "CE" : "PE"}`}
        />
      )}
    </div>
  );
}
