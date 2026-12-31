"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useState } from "react";

import { AutoNote, hm, Pnl, price, rupees, Seg, SideIcon, Strategies, StrategyList, Tags, toneOf } from "@/components/fno/calls/bits";
import { useCallsLive } from "@/components/fno/calls/hits";
import { endpoints } from "@/lib/api";
import { type CallItem, countdown, type Mark, moneyUsed, onTrack, priceNow, qtyOf, track, VALID_S, withPeak } from "@/lib/fno/calls";

/** Seconds left to buy, ticking; 0 once over. */
function useLeft(till: number): number {
  const [now, setNow] = useState(() => Date.now() / 1000);
  const over = now >= till;
  useEffect(() => {
    if (over) return;
    const id = setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => clearInterval(id);
  }, [over]);
  return Math.max(0, till - now);
}

const pct = (now: number, from: number) => {
  const v = (now / from - 1) * 100;
  return <span className={toneOf(v)}>{`${v < 0 ? "−" : "+"}${Math.abs(v).toFixed(1)}%`}</span>;
};

/** A running call: money used, live profit, where the price is between stop and target, and the
 * paper trade button while it can be bought. A wallet trade (`i.own`) shows its own money and
 * takes its price from the wallet (`now`). */
export function RunningCard({ i: item, small, desktop, now: own = null, onWallet }: { i: CallItem; small: number; desktop: boolean; now?: number | null; onWallet?: () => void }) {
  const qc = useQueryClient();
  const { ltp, peaks } = useCallsLive();
  const i = withPeak(item, peaks[item.key]);
  const [pick, setPick] = useState(small);
  const [open, setOpen] = useState(false);
  const live = i.live!;
  const left = useLeft(live.validTill);
  const buy = useMutation({
    mutationFn: () => {
      const n = pick === small ? small : undefined; // none = the user's own 1%-risk lots
      return i.kind === "call" ? endpoints.fnoTakeCall(i.id, n) : endpoints.fnoTakeWatch(i.id, n);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["fno-calls"] });
      void qc.invalidateQueries({ queryKey: ["fno-paper"] });
    },
  });

  const mine = i.own !== undefined;
  const entry = i.entry!;
  const qty = qtyOf(i, pick);
  const lots = i.lotSize ? qty / i.lotSize : 0;
  const now = own ?? priceNow(i, ltp);
  const profit = now === null ? null : (now - entry) * qty;
  const paused = live.skip === "paused";
  const canBuy = !live.taken && !paused && left > 0;
  const tooHigh = now !== null && live.max !== null && now > live.max;
  const profitName = mine ? "Your profit now" : "Profit now";
  const nowName = "Price now";

  const clock = canBuy ? (
    <>
      <b className="text-[15px] tabular-nums text-f-up" data-testid="call-left">
        {countdown(left)}
      </b>{" "}
      <span className={`text-xs text-f-mu ${desktop ? "" : "block"}`}>left to buy</span>
    </>
  ) : (
    <span className="text-[13px] text-f-mu">Running</span>
  );
  const seg =
    live.lots > 0 && live.lots !== small ? (
      <Seg
        label="Lots"
        full={!desktop}
        value={pick}
        onChange={setPick}
        options={[
          [small, `${small} lots`],
          [live.lots, `${live.lots} lot${live.lots === 1 ? "" : "s"} · 1% risk`],
        ]}
      />
    ) : null;
  const button = (
    <button
      type="button"
      disabled={buy.isPending || tooHigh}
      onClick={() => buy.mutate()}
      className={`whitespace-nowrap rounded-[10px] bg-f-tx px-4 py-3 text-sm font-bold tabular-nums text-f-bg disabled:opacity-45 ${desktop ? "" : "mt-2.5 w-full"}`}
    >
      {buy.isPending ? "Placing…" : tooHigh ? `Price above ${price(live.max)}` : `Paper trade · ${rupees(now === null ? moneyUsed(i, pick) : now * pick * i.lotSize)}`}
    </button>
  );
  const upTo = <span className="whitespace-nowrap text-xs text-f-z">Buy up to {price(live.max)}</span>;
  const over = (
    <span className="text-xs text-f-z">{paused ? "Paused today" : left > 0 && live.skip ? `Not for you: ${live.skip}` : "Time to buy is over"}</span>
  );
  const link = `rounded-[10px] border border-f-ln2 px-3.5 py-2.5 text-center text-[13px] font-semibold ${desktop ? "" : "mt-1 block w-full"}`;
  const paper = mine ? (
    <Link href="/fno" className={link}>
      Open on Live
    </Link>
  ) : (
    <button type="button" onClick={onWallet} className={link}>
      See in My wallet
    </button>
  );
  const more = open && (
    <div className="pb-3">
      <StrategyList i={i} />
      <p className="mt-2 text-xs text-f-z">
        {i.pair
          ? `Both are sold together when their price falls to the stop loss, or at 15:15. Once up ${i.pair.rule.arm_pct}%, the stop loss follows the best price and gives back ${i.pair.rule.give_pct}% of the profit.`
          : mine
          ? "Sold when the option reaches its stop loss or target. Intraday trades are also sold at 15:15."
          : `Closes when Nifty reaches ${live.stopLevel.toLocaleString("en-IN")} or ${live.targetLevel.toLocaleString("en-IN")}, or at 15:15.`}
      </p>
    </div>
  );
  const toggle = (cls: string) => (
    <button type="button" aria-expanded={open} aria-label="Strategies" onClick={() => setOpen(!open)} className={`flex min-w-0 items-center gap-2 text-left text-[13px] ${cls}`}>
      <Strategies i={i} />
      <span className={`flex-none text-[10px] text-f-z transition-transform ${open ? "rotate-180" : ""}`} aria-hidden>
        ▼
      </span>
    </button>
  );

  return (
    <article className="relative mb-3 overflow-hidden rounded-2xl border border-f-ln bg-f-pn2 px-4 pb-4 pt-[18px]" data-testid={i.key}>
      {canBuy && <i className="absolute left-0 top-0 h-[3px] bg-f-up transition-[width] duration-1000 ease-linear" style={{ width: `${Math.min(100, (left / VALID_S) * 100)}%` }} aria-hidden />}
      <div className="flex items-center gap-3">
        {!desktop && <SideIcon side={i.side} className="bg-f-ln" />}
        <div className={`min-w-0 flex-1 ${desktop ? "flex flex-wrap items-center gap-2" : ""}`}>
          <p className="flex items-center gap-2" data-testid="card-title">
            <b className="whitespace-nowrap text-base font-semibold leading-tight">{i.name}</b>
            {desktop && <span className="whitespace-nowrap rounded border border-f-ln2 px-1 text-[11px] font-semibold text-f-mu">{i.side}</span>}
            <Tags i={i} />
          </p>
          <p className={`text-f-mu ${desktop ? "text-[13px]" : "text-xs"}`}>
            {i.expiry} expiry · {hm(i.ts)}
          </p>
        </div>
        <div className="flex-none text-right">{clock}</div>
      </div>

      {desktop ? (
        <dl className="mt-3.5 flex justify-between gap-4 tabular-nums">
          <Big k={`Money used · ${lots} lots`} v={rupees(entry * qty)} />
          <Big k={nowName} v={price(now)} cls="text-center" />
          <Big k={<>{profitName} {now !== null && pct(now, entry)}</>} v={<Pnl v={profit} />} cls="text-right" testId="call-profit" />
        </dl>
      ) : (
        <div className="mt-4 flex items-end justify-between tabular-nums">
          <div>
            <p className="text-xs text-f-z">{profitName}</p>
            <p className="text-[32px] font-bold leading-tight tracking-tight" data-testid="call-profit">
              <Pnl v={profit} />
            </p>
          </div>
          <div className="text-right">
            <p className="text-[13px]">{now === null ? <span className="text-f-z">{nowName}</span> : pct(now, entry)}</p>
            <p className="text-lg font-semibold">{price(now)}</p>
          </div>
        </div>
      )}

      <Track marks={track(i, mine)} entry={entry} now={now} qty={qty} />

      {!desktop && (
        <>
          <p className="flex justify-between border-t border-f-ln2 py-2.5 text-[13px] tabular-nums">
            <span className="text-f-mu">Money used</span>
            <span>
              <b className="font-semibold">{rupees(entry * qty)}</b> <span className="text-f-z">· {lots} lots</span>
            </span>
          </p>
          {toggle("w-full justify-between border-t border-f-ln2 py-2.5")}
          {more}
          {canBuy ? (
            <>
              {seg}
              {button}
              <p className="mt-2 text-center">{upTo}</p>
            </>
          ) : live.taken ? (
            paper
          ) : (
            <p className="text-center">{over}</p>
          )}
        </>
      )}
      {desktop && (
        <>
          <div className="flex flex-wrap items-center gap-3 border-t border-f-ln2 pt-3.5">
            {toggle("flex-1 basis-[130px]")}
            {canBuy ? (
              <>
                {upTo}
                {seg}
                {button}
              </>
            ) : live.taken ? (
              paper
            ) : (
              over
            )}
          </div>
          {open && <div className="pt-3">{more}</div>}
        </>
      )}
      <AutoNote i={i} />
      {buy.error && <p className="mt-2 text-xs text-f-dn">{buy.error.message}</p>}
    </article>
  );
}

function Big({ k, v, cls = "", testId }: { k: React.ReactNode; v: React.ReactNode; cls?: string; testId?: string }) {
  return (
    <div className={cls}>
      <dt className="whitespace-nowrap text-xs text-f-z">{k}</dt>
      <dd className="whitespace-nowrap text-xl font-semibold" data-testid={testId}>
        {v}
      </dd>
    </div>
  );
}

/** The line between the two end prices, with the mark between them, the entry and the live price. */
function Track({ marks: [left, mid, right], entry, now, qty }: { marks: [Mark, Mark, Mark]; entry: number; now: number | null; qty: number }) {
  const at = (v: number) => onTrack(left.price, right.price, v);
  const e = at(entry);
  const m = at(mid.price ?? entry);
  const c = now === null ? e : at(now);
  const color = now !== null && now < entry ? "bg-f-dn" : "bg-f-up";
  const mark = (k: Mark, cls: string, style?: React.CSSProperties) => (
    <div className={`absolute whitespace-nowrap ${cls}`} style={style}>
      <p className="text-xs text-f-z">{k.name}</p>
      <p className="text-sm font-semibold">{price(k.price)}</p>
      {k.money && k.price !== null && (
        <p className="text-xs font-semibold">
          <Pnl v={(k.price - entry) * qty} />
        </p>
      )}
    </div>
  );
  return (
    <div className="mt-5 tabular-nums" data-testid="call-track">
      <div className="relative mx-1.5 h-1 rounded bg-f-ln2" aria-hidden>
        <i className={`absolute top-0 h-1 transition-all duration-500 ${color}`} style={{ left: `${Math.min(e, c)}%`, width: `${Math.abs(c - e)}%` }} />
        <i className="absolute -top-1 h-3 w-0.5 -translate-x-1/2 bg-f-mu" style={{ left: `${m}%` }} />
        {now !== null && <i className={`absolute -top-[5px] size-3.5 -translate-x-1/2 rounded-full ring-[3px] ring-f-pn2 transition-[left] duration-500 ${color}`} style={{ left: `${c}%` }} />}
      </div>
      <div className="relative mt-3 h-[68px]">
        {mark(left, "left-0")}
        {mark(mid, "-translate-x-1/2 text-center", { left: `${Math.min(63, Math.max(37, m))}%` })}
        {mark(right, "right-0 text-right")}
      </div>
    </div>
  );
}
