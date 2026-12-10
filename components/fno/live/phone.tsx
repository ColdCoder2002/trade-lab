"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { ChartWait, FnoChart } from "@/components/fno/chart/fno-chart";
import { BackIcon, Chevron, Flash, Signed, StaleBar, TradeButtons, isStale } from "@/components/fno/live/bits";
import { LowerPicker, lowerLine, OptionStats, type LiveProps, type LowerKey } from "@/components/fno/live/desktop";
import { useFnoChart } from "@/hooks/use-fno-live";
import {
  compact,
  expiryLabel,
  f0,
  f2,
  findSide,
  fixed,
  itm,
  maxOi,
  oiChange,
  pc,
  sg,
  sideLabel,
  spotIndex,
  type ChainRow,
  type LiveSnapshot,
  type OptionSide,
  type PrevOi,
  type Side,
} from "@/lib/fno/live";

const ROW = 54;
const NUM = "font-fmono tabular-nums";

type Col = { name: string; head: (s: Side) => string; cell: (q: OptionSide, prev: PrevOi | undefined) => React.ReactNode };

const COLS: Col[] = [
  {
    name: "Price",
    head: (s) => (s === "ce" ? "Call price" : "Put price"),
    cell: (q) => (
      <>
        <Flash value={Number(q.ltp)} className="text-sm font-medium">
          ₹{f2(q.ltp)}
        </Flash>
        <Signed value={Number(q.change_pct ?? 0)} className="mt-px text-[11px]">
          {pc(q.change_pct)}
        </Signed>
      </>
    ),
  },
  {
    name: "OI",
    head: (s) => (s === "ce" ? "Call OI" : "Put OI"),
    cell: (q, prev) => {
      const c = oiChange(q, prev);
      return (
        <>
          <span className={`${NUM} text-sm font-medium`}>{compact(q.oi)}</span>
          {c && (
            <Signed value={c.chg} className="mt-px text-[11px]">
              {pc(c.pct)}
            </Signed>
          )}
        </>
      );
    },
  },
  { name: "IV", head: () => "IV", cell: (q) => <span className={`${NUM} text-sm font-medium`}>{fixed(q.iv, 2)}</span> },
  { name: "Delta", head: () => "Delta", cell: (q) => <span className={`${NUM} text-sm font-medium`}>{fixed(q.delta, 2)}</span> },
  { name: "Theta", head: () => "Theta", cell: (q) => <span className={`${NUM} text-sm font-medium`}>{fixed(q.theta, 2)}</span> },
  { name: "Gamma", head: () => "Gamma", cell: (q) => <span className={`${NUM} text-sm font-medium`}>{fixed(q.gamma, 4)}</span> },
  { name: "Vega", head: () => "Vega", cell: (q) => <span className={`${NUM} text-sm font-medium`}>{fixed(q.vega, 2)}</span> },
];

type Sheet = "exp" | "cols" | "chart" | null;

export function PhoneLive(props: LiveProps & { opt: string | null; openOpt: (token: string) => void; closeOpt: () => void }) {
  if (props.opt) return <PhoneOption {...props} token={props.opt} />;
  return <PhoneChain {...props} />;
}

function PhoneChain({ snap, prevOi, updatedAt, now, live, failed, slowed, onExpiry, openOpt }: LiveProps & { openOpt: (token: string) => void }) {
  const [sheet, setSheet] = useState<Sheet>(null);
  const [shown, setShown] = useState<Record<string, boolean>>(() => Object.fromEntries(COLS.map((c) => [c.name, true])));
  const cols = COLS.filter((c) => shown[c.name]);
  const left = [...cols].reverse();
  const spot = Number(snap.spot.ltp);
  const at = spotIndex(snap.rows, spot);
  const max = maxOi(snap.rows) || 1;
  const stale = isStale(updatedAt, now, live);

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

  const expiry = snap.expiries.find((e) => e.date === snap.expiry);
  const side = (s: Side, list: Col[], r: ChainRow) => {
    const q = r[s];
    return list.map((c) => (
      <div
        key={c.name}
        role={q ? "button" : undefined}
        onClick={() => q && openOpt(q.token)}
        className={`flex h-[54px] w-[80px] flex-none flex-col justify-center border-b border-f-pn2 px-2 ${s === "ce" ? "items-start" : "items-end"} ${
          itm(s, r.strike, spot) ? (s === "ce" ? "bg-f-ce/[.045]" : "bg-f-pe/[.045]") : ""
        }`}
      >
        {q ? c.cell(q, prevOi) : <span className="text-f-z">—</span>}
      </div>
    ));
  };

  return (
    <div className={`flex h-dvh flex-col overflow-hidden ${stale ? "[&_.font-fmono]:opacity-60" : ""}`}>
      <div className="flex h-[52px] flex-none items-center gap-2.5 border-b border-f-ln px-3">
        <Link href="/" aria-label="Back to equity" className="grid h-9 w-9 place-items-center rounded-lg">
          <BackIcon />
        </Link>
        <span className="flex items-center gap-1.5 text-[17px] font-bold">NIFTY 50</span>
        <span className={`${NUM} ml-auto text-[11px] text-f-z`}>{snap.time_ist}</span>
        <IconButton label="Chart" onClick={() => setSheet("chart")}>
          <path d="M7 3v18M17 3v18" />
          <rect x="4" y="7" width="6" height="9" rx="1" />
          <rect x="14" y="6" width="6" height="7" rx="1" />
        </IconButton>
        <IconButton label="Columns" onClick={() => setSheet("cols")}>
          <path d="M4 6h16M4 12h16M4 18h16" />
          <circle cx="9" cy="6" r="2" fill="var(--color-f-bg)" />
          <circle cx="15" cy="12" r="2" fill="var(--color-f-bg)" />
          <circle cx="8" cy="18" r="2" fill="var(--color-f-bg)" />
        </IconButton>
      </div>
      <StaleBar updatedAt={updatedAt} now={now} live={live} failed={failed} slowed={slowed} />

      <div className="flex min-h-0 flex-1 flex-col" data-testid="phone-chain">
        <div className="grid flex-none border-b border-f-ln" style={{ gridTemplateColumns: "minmax(0,1fr) 112px minmax(0,1fr)" }}>
          <div ref={hL} className="overflow-hidden">
            <div className="flex w-max min-w-full justify-end">
              {left.map((c) => (
                <div key={c.name} className="w-[80px] flex-none whitespace-nowrap px-2 py-[11px] text-left text-xs text-f-mu">
                  {c.head("ce")}
                </div>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSheet("exp")}
            className="flex items-center justify-center gap-1 border-x border-f-ln bg-f-pn2 text-sm font-bold"
            aria-label="Expiry"
          >
            {expiry ? expiryLabel(expiry.date) : "—"} <Chevron />
          </button>
          <div ref={hR} className="overflow-hidden">
            <div className="flex w-max min-w-full">
              {cols.map((c) => (
                <div key={c.name} className="w-[80px] flex-none whitespace-nowrap px-2 py-[11px] text-right text-xs text-f-mu">
                  {c.head("pe")}
                </div>
              ))}
            </div>
          </div>
        </div>

        <div ref={body} className="fno-noscroll relative min-h-0 flex-1 overflow-y-auto">
          <div className="relative grid" style={{ gridTemplateColumns: "minmax(0,1fr) 112px minmax(0,1fr)" }}>
            <div ref={bL} onScroll={onL} className="fno-noscroll overflow-x-auto" data-testid="calls-scroll">
              <div className="w-max min-w-full">
                {snap.rows.map((r) => (
                  <div key={r.strike} className="flex justify-end">
                    {side("ce", left, r)}
                  </div>
                ))}
              </div>
            </div>
            <div className="border-x border-f-ln bg-f-pn2">
              {snap.rows.map((r) => (
                <div
                  key={r.strike}
                  role="button"
                  onClick={() => r.ce && openOpt(r.ce.token)}
                  className="flex h-[54px] cursor-pointer flex-col items-center justify-center border-b border-f-pn2"
                >
                  <b className={`${NUM} text-sm font-bold`}>{f0(r.strike)}</b>
                  <div className="mt-[5px] flex h-1 w-full items-center justify-center">
                    <i className="h-0.5 rounded-sm bg-f-ce transition-[width] duration-500" style={{ width: `${((r.ce?.oi ?? 0) / max) * 50}%` }} />
                    <i className="h-0.5 rounded-sm bg-f-pe transition-[width] duration-500" style={{ width: `${((r.pe?.oi ?? 0) / max) * 50}%` }} />
                  </div>
                </div>
              ))}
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
            <div className="pointer-events-none absolute inset-x-0 z-[3] border-t-[1.5px] border-f-tx transition-[top] duration-500" style={{ top: at * ROW }}>
              <span className="absolute left-1/2 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full bg-f-tx px-2.5 py-0.5 font-fmono text-[11px] font-semibold text-f-bg">
                {f2(snap.spot.ltp)} &nbsp;|&nbsp; {sg(snap.spot.change)}
              </span>
            </div>
          </div>
        </div>
      </div>

      <BottomSheet open={sheet !== null} onClose={() => setSheet(null)}>
        {sheet === "exp" && (
          <>
            <SheetTitle>Expiry</SheetTitle>
            {snap.expiries.map((e) => (
              <button
                key={e.date}
                type="button"
                onClick={() => {
                  onExpiry(e.date);
                  setSheet(null);
                }}
                className={`flex w-full items-center justify-between border-b border-f-ln px-1 py-3 font-semibold ${e.date === snap.expiry ? "text-f-am" : ""}`}
              >
                <span>{expiryLabel(e.date)} {e.date.slice(0, 4)}</span>
                <span className="text-xs text-f-z">
                  {e.monthly ? "Monthly" : "Weekly"} · {e.days} days
                </span>
              </button>
            ))}
          </>
        )}
        {sheet === "cols" && (
          <>
            <SheetTitle>Columns</SheetTitle>
            {COLS.map((c) => (
              <button
                key={c.name}
                type="button"
                role="switch"
                aria-checked={shown[c.name]}
                onClick={() => setShown({ ...shown, [c.name]: !shown[c.name] })}
                className="flex w-full items-center justify-between border-b border-f-ln px-1 py-3 font-semibold"
              >
                <span>{c.name}</span>
                <span className={`relative h-[22px] w-[38px] rounded-full transition-colors ${shown[c.name] ? "bg-f-am" : "bg-f-ln2"}`}>
                  <span className={`absolute top-[3px] h-4 w-4 rounded-full bg-white transition-[left] ${shown[c.name] ? "left-[19px]" : "left-[3px]"}`} />
                </span>
              </button>
            ))}
          </>
        )}
        {sheet === "chart" && <ChartSheet snap={snap} updatedAt={updatedAt} live={live} />}
      </BottomSheet>
    </div>
  );
}

function ChartSheet({ snap, updatedAt, live }: { snap: LiveSnapshot; updatedAt: number; live: boolean }) {
  const ch = useFnoChart(snap.index_token, Number(snap.spot.ltp), updatedAt, live);
  return (
    <>
      <div className="flex items-baseline justify-between">
        <b>NIFTY 50 · 5m</b>
        <span className="flex gap-2">
          <span className={NUM}>{f2(snap.spot.ltp)}</span>
          <Signed value={Number(snap.spot.change)}>{pc(snap.spot.change_pct)}</Signed>
        </span>
      </div>
      <div className="mt-2 h-[240px]">
        <FnoChart bars={ch.bars} name="NIFTY 50" digits={0} compactLegend />
      </div>
      <Stats
        items={[
          ["Fut", f2(snap.future?.ltp)],
          ["VIX", f2(snap.vix?.ltp)],
          ["PCR", snap.pcr ?? "—"],
          ["Max pain", f0(snap.max_pain)],
        ]}
      />
    </>
  );
}

function Stats({ items }: { items: [string, React.ReactNode][] }) {
  return (
    <div className="my-2 grid grid-cols-4 gap-1.5">
      {items.map(([k, v]) => (
        <div key={k} className="rounded-lg bg-f-pn2 px-2 py-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-[.06em] text-f-z">{k}</div>
          <div className={`${NUM} font-semibold`}>{v}</div>
        </div>
      ))}
    </div>
  );
}

function PhoneOption({
  snap,
  prevOi,
  updatedAt,
  now,
  live,
  failed,
  slowed,
  token,
  openOpt,
  closeOpt,
}: LiveProps & { token: string; openOpt: (token: string) => void; closeOpt: () => void }) {
  const found = findSide(snap.rows, token);
  const [lowerKey, setLowerKey] = useState<LowerKey>("oi");
  const ch = useFnoChart(token, found ? Number(found.q.ltp) : undefined, updatedAt, live);
  const lower = useMemo(() => lowerLine(ch.data, lowerKey), [ch.data, lowerKey]);
  const stale = isStale(updatedAt, now, live);

  if (!found) {
    return (
      <div className="flex h-dvh flex-col items-center justify-center gap-4 px-6 text-center text-sm text-f-mu">
        This strike is no longer in the live window around the price.
        <button type="button" onClick={closeOpt} className="rounded-lg bg-f-am px-4 py-2 font-semibold text-f-on">
          Back to the chain
        </button>
      </div>
    );
  }
  const { row, side, q } = found;
  const depth = snap.depth?.token === token ? snap.depth : null;

  return (
    <div className={`flex h-dvh flex-col overflow-hidden ${stale ? "[&_.font-fmono]:opacity-60" : ""}`}>
      <div className="flex h-[52px] flex-none items-center gap-2.5 border-b border-f-ln px-3">
        <button type="button" onClick={closeOpt} aria-label="Back" className="grid h-9 w-9 place-items-center rounded-lg">
          <BackIcon />
        </button>
        <span className="text-[17px] font-bold">
          {f0(row.strike)} {sideLabel(side)}
        </span>
        <span className="text-[13px] text-f-z">{expiryLabel(snap.expiry)}</span>
        <div className="ml-auto flex overflow-hidden rounded-lg border border-f-ln" role="group" aria-label="Call or put">
          {(["ce", "pe"] as const).map((s) => {
            const t = s === "ce" ? row.ce : row.pe;
            const on = s === side;
            return (
              <button
                key={s}
                type="button"
                aria-pressed={on}
                disabled={!t}
                onClick={() => t && !on && openOpt(t.token)}
                className={`px-4 py-1.5 text-xs font-bold ${on ? (s === "ce" ? "bg-f-ce text-f-on" : "bg-f-pe text-f-on") : "text-f-mu"}`}
              >
                {sideLabel(s)}
              </button>
            );
          })}
        </div>
      </div>
      <StaleBar updatedAt={updatedAt} now={now} live={live} failed={failed} slowed={slowed} />
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="flex items-baseline gap-2.5 px-3 pt-2.5">
          <Flash value={Number(q.ltp)} className="text-[28px] font-bold">
            {f2(q.ltp)}
          </Flash>
          <Signed value={Number(q.change_pct ?? 0)}>{pc(q.change_pct)}</Signed>
          <span className="ml-auto">
            <LowerPicker value={lowerKey} onChange={setLowerKey} />
          </span>
        </div>
        <div className="relative h-[320px] p-1.5">
          <FnoChart key={token} bars={ch.bars} name={`${f0(row.strike)} ${sideLabel(side)}`} digits={2} lower={lower} compactLegend />
          {!ch.data && <ChartWait />}
          <div className="pointer-events-none absolute left-3 top-7 z-10">
            <OptionStats q={q} oi={oiChange(q, prevOi)} />
          </div>
        </div>
        <div className="px-3 pb-3">
          <Stats
            items={[
              ["IV", fixed(q.iv, 2)],
              ["Delta", fixed(q.delta, 2)],
              ["Theta", fixed(q.theta, 2)],
              ["Vega", fixed(q.vega, 2)],
            ]}
          />
          {depth && (
            <table className="w-full border-collapse text-xs" data-testid="depth">
              <thead>
                <tr className="text-[11px] text-f-z">
                  <th className="px-1.5 py-0.5 text-right font-medium">Bid qty</th>
                  <th className="px-1.5 py-0.5 text-right font-medium">Bid</th>
                  <th className="px-1.5 py-0.5 text-left font-medium">Ask</th>
                  <th className="px-1.5 py-0.5 text-left font-medium">Ask qty</th>
                </tr>
              </thead>
              <tbody className={NUM}>
                {Array.from({ length: Math.max(depth.buy.length, depth.sell.length) }, (_, i) => (
                  <tr key={i}>
                    <td className="px-1.5 py-0.5 text-right text-f-z">{depth.buy[i] ? f0(depth.buy[i].qty) : ""}</td>
                    <td className="px-1.5 py-0.5 text-right text-f-up">{depth.buy[i] ? f2(depth.buy[i].price) : ""}</td>
                    <td className="px-1.5 py-0.5 text-left text-f-dn">{depth.sell[i] ? f2(depth.sell[i].price) : ""}</td>
                    <td className="px-1.5 py-0.5 text-left text-f-z">{depth.sell[i] ? f0(depth.sell[i].qty) : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
      <div className="flex flex-none items-center gap-2.5 border-t border-f-ln px-3 py-2.5">
        <div className="flex flex-col text-[13px]">
          <span className={NUM}>1 lot · {snap.lot_size}</span>
          <span className={`${NUM} text-xs text-f-mu`}>≈ ₹{f0(Number(q.ltp) * snap.lot_size)}</span>
        </div>
        <TradeButtons big />
      </div>
    </div>
  );
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} className="grid h-9 w-9 place-items-center rounded-lg text-f-tx">
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
        {children}
      </svg>
    </button>
  );
}

function SheetTitle({ children }: { children: React.ReactNode }) {
  return <div className="mb-1 text-[11px] font-semibold uppercase tracking-[.06em] text-f-z">{children}</div>;
}

function BottomSheet({ open, onClose, children }: { open: boolean; onClose: () => void; children: React.ReactNode }) {
  return (
    <>
      <div
        aria-hidden
        onClick={onClose}
        className={`fixed inset-0 z-[19] bg-black/55 transition-opacity duration-300 ${open ? "opacity-100" : "pointer-events-none opacity-0"}`}
      />
      <div
        role="dialog"
        aria-hidden={!open}
        className={`fixed inset-x-0 bottom-0 z-20 max-h-[80%] overflow-auto rounded-t-[18px] border-t border-f-ln2 bg-f-pn px-3.5 pb-5 pt-2.5 transition-transform duration-300 ${
          open ? "translate-y-0" : "translate-y-[105%]"
        }`}
      >
        <div className="mx-auto mb-2.5 h-1 w-10 rounded-sm bg-f-ln2" />
        {open && children}
      </div>
    </>
  );
}
