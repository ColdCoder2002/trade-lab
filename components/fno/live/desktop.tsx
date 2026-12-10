"use client";

import { Fragment, useMemo, useState } from "react";

import { ChartWait, FnoChart, type LowerLine } from "@/components/fno/chart/fno-chart";
import { Flash, Signed, StaleBar, TradeButtons, isStale } from "@/components/fno/live/bits";
import { useFnoChart } from "@/hooks/use-fno-live";
import {
  HEAT_LABEL,
  closeTab,
  compact,
  expiryLong,
  f0,
  f2,
  findSide,
  fixed,
  heat,
  heatScale,
  itm,
  oiChange,
  openTab,
  pc,
  sg,
  sideLabel,
  spotIndex,
  type ChartTab,
  type FnoChart as ChartData,
  type HeatMode,
  type LiveSnapshot,
  type OptionSide,
  type PrevOi,
  type Side,
} from "@/lib/fno/live";

export type LiveProps = {
  snap: LiveSnapshot;
  prevOi: PrevOi | undefined;
  updatedAt: number;
  now: number;
  live: boolean;
  failed: boolean;
  slowed: boolean;
  onExpiry: (e: string) => void;
};

const NUM = "font-fmono tabular-nums";

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline gap-1.5 whitespace-nowrap">
      <span className="text-[11px] font-semibold uppercase tracking-[.06em] text-f-z">{label}</span>
      {children}
    </div>
  );
}

function Strip({ snap }: { snap: LiveSnapshot }) {
  const s = snap.spot;
  return (
    <div className="flex flex-none flex-wrap items-center gap-x-[22px] gap-y-1 border-b border-f-ln px-3.5 py-2" data-testid="fno-strip">
      <Item label="Nifty">
        <Flash value={Number(s.ltp)} className="font-semibold">{f2(s.ltp)}</Flash>
        <Signed value={Number(s.change)}>
          {sg(s.change)} ({pc(s.change_pct)})
        </Signed>
      </Item>
      {snap.future && (
        <Item label="Fut">
          <Flash value={Number(snap.future.ltp)} className="font-semibold">{f2(snap.future.ltp)}</Flash>
          <span className={`${NUM} text-xs text-f-z`} title="Futures minus spot">{sg(snap.future.basis)}</span>
        </Item>
      )}
      {snap.vix && (
        <Item label="VIX">
          <Flash value={Number(snap.vix.ltp)} className="font-semibold">{f2(snap.vix.ltp)}</Flash>
          <Signed value={Number(snap.vix.change)}>{pc(snap.vix.change_pct)}</Signed>
        </Item>
      )}
      <Item label="PCR">
        <span className={`${NUM} font-semibold`}>{snap.pcr ?? "—"}</span>
      </Item>
      <Item label="Max pain">
        <span className={`${NUM} font-semibold`}>{f0(snap.max_pain)}</span>
      </Item>
      <Item label="Straddle">
        <span className={`${NUM} font-semibold`}>{f2(snap.straddle)}</span>
      </Item>
      <Item label="Support">
        <span className={`${NUM} font-semibold text-f-pe`}>{f0(snap.support)}</span>
        <span className="ml-1.5 text-[11px] font-semibold uppercase tracking-[.06em] text-f-z">Resistance</span>
        <span className={`${NUM} font-semibold text-f-ce`}>{f0(snap.resistance)}</span>
      </Item>
      <span className={`${NUM} ml-auto text-xs text-f-z`} title={`Time of these prices (IST) · DB ${snap.timing.db_ms} ms · Angel ${snap.timing.angel_ms} ms · maths ${snap.timing.calc_ms} ms`}>
        {snap.time_ist}
      </span>
    </div>
  );
}

const LOWER = [
  { key: "oi", label: "OI", digits: 0 },
  { key: "iv", label: "IV", digits: 2 },
  { key: "delta", label: "Δ", digits: 2 },
  { key: "theta", label: "Θ", digits: 2 },
] as const;
export type LowerKey = (typeof LOWER)[number]["key"];

export function lowerLine(data: ChartData | undefined, key: LowerKey): LowerLine | null {
  if (!data || data.kind === "INDEX") return null;
  const spec = LOWER.find((l) => l.key === key) ?? LOWER[0];
  if (key === "oi") return { label: spec.label, digits: 0, points: data.oi };
  const points = data.greeks.flatMap((g) => (g[key] === null ? [] : [{ t: g.t, v: g[key] as number }]));
  return { label: spec.label, digits: spec.digits, points };
}

export function LowerPicker({ value, onChange }: { value: LowerKey; onChange: (k: LowerKey) => void }) {
  return (
    <div className="flex gap-0.5 rounded-[7px] bg-f-pn2 p-0.5" role="group" aria-label="Line under the chart">
      {LOWER.map((l) => (
        <button
          key={l.key}
          type="button"
          aria-pressed={value === l.key}
          onClick={() => onChange(l.key)}
          className={`rounded-[5px] px-2 py-1 text-[11px] font-bold transition-colors ${value === l.key ? "bg-f-am text-[#111]" : "text-f-mu hover:text-f-tx"}`}
        >
          {l.label}
        </button>
      ))}
    </div>
  );
}

export function OptionStats({ q, oi }: { q: OptionSide; oi: ReturnType<typeof oiChange> }) {
  return (
    <div className="flex flex-wrap gap-x-2 font-fmono text-[11px]">
      <span className="text-f-z">OI</span>
      <span>{compact(q.oi)}</span>
      {oi && <Signed value={oi.chg}>{pc(oi.pct)}</Signed>}
      <span className="ml-2 text-f-z">IV</span>
      <span>{fixed(q.iv, 2)}</span>
      <span className="ml-2 text-f-z">Δ</span>
      <span>{fixed(q.delta, 2)}</span>
      <span className="ml-2 text-f-z">Θ</span>
      <span>{fixed(q.theta, 2)}</span>
    </div>
  );
}

function ChartPanel({
  snap,
  prevOi,
  tabs,
  active,
  setActive,
  close,
  full,
  setFull,
  updatedAt,
  live,
}: {
  snap: LiveSnapshot;
  prevOi: PrevOi | undefined;
  tabs: ChartTab[];
  active: number;
  setActive: (i: number) => void;
  close: (i: number) => void;
  full: boolean;
  setFull: (f: boolean) => void;
  updatedAt: number;
  live: boolean;
}) {
  const [showOi, setShowOi] = useState(true);
  const [lowerKey, setLowerKey] = useState<LowerKey>("oi");
  const tab = tabs[active] ?? tabs[0];
  const found = tab.kind === "option" ? findSide(snap.rows, tab.token) : null;
  const contract = tab.kind === "index" ? snap.index_token : tab.token;
  const price = tab.kind === "index" ? Number(snap.spot.ltp) : found ? Number(found.q.ltp) : undefined;
  const ch = useFnoChart(contract, price, updatedAt, live);
  const strikes = useMemo(
    () => snap.rows.map((r) => ({ strike: Number(r.strike), ce: r.ce?.oi ?? 0, pe: r.pe?.oi ?? 0 })),
    [snap.rows],
  );
  const lower = useMemo(() => lowerLine(ch.data, lowerKey), [ch.data, lowerKey]);

  return (
    <div className="flex min-h-0 flex-col overflow-hidden rounded-[10px] border border-f-ln bg-f-pn">
      <div className="flex flex-none items-center gap-1.5 overflow-x-auto border-b border-f-ln p-2 fno-noscroll" role="tablist">
        {tabs.map((t, i) => {
          const f = t.kind === "option" ? findSide(snap.rows, t.token) : null;
          return (
            <div
              key={t.kind === "index" ? "index" : t.token}
              role="tab"
              aria-selected={i === active}
              tabIndex={0}
              onClick={() => setActive(i)}
              onKeyDown={(e) => e.key === "Enter" && setActive(i)}
              className={`flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-[13px] transition-colors ${
                i === active ? "border-f-ln2 bg-f-pn2 text-f-tx shadow-[inset_0_-2px_0_#f5b301]" : "border-transparent text-f-mu hover:bg-f-pn2"
              }`}
            >
              {t.kind === "index" ? (
                <>
                  <b>NIFTY 50</b>
                  <span className={NUM}>{f2(snap.spot.ltp)}</span>
                </>
              ) : (
                <>
                  <b>
                    {f0(t.strike)} <span className={t.side === "ce" ? "text-f-ce" : "text-f-pe"}>{sideLabel(t.side)}</span>
                  </b>
                  {f && <span className={NUM}>{f2(f.q.ltp)}</span>}
                  {f && <Signed value={Number(f.q.change_pct ?? 0)}>{pc(f.q.change_pct)}</Signed>}
                  <button
                    type="button"
                    aria-label="Close chart"
                    onClick={(e) => {
                      e.stopPropagation();
                      close(i);
                    }}
                    className="rounded px-1 text-xs text-f-z hover:bg-f-ln2 hover:text-f-tx"
                  >
                    ✕
                  </button>
                </>
              )}
            </div>
          );
        })}
        <span className="ml-auto" />
        {tab.kind === "index" ? (
          <ToolButton on={showOi} onClick={() => setShowOi(!showOi)} title="OI at each strike">
            OI
          </ToolButton>
        ) : (
          <LowerPicker value={lowerKey} onChange={setLowerKey} />
        )}
        <ToolButton on={full} onClick={() => setFull(!full)} title={full ? "Show the chain" : "Full chart"}>
          {full ? "⤡" : "⤢"}
        </ToolButton>
      </div>
      <div className="relative min-h-0 flex-1 p-1.5">
        {ch.error && !ch.data ? (
          <p className="mt-16 text-center text-sm text-red-400">{(ch.error as Error).message}</p>
        ) : (
          <FnoChart
            key={contract}
            bars={ch.bars}
            name={tab.kind === "index" ? "NIFTY 50" : `${f0(tab.strike)} ${sideLabel(tab.side)}`}
            digits={tab.kind === "index" ? 0 : 2}
            strikes={tab.kind === "index" && showOi ? strikes : null}
            support={tab.kind === "index" && snap.support ? Number(snap.support) : null}
            resistance={tab.kind === "index" && snap.resistance ? Number(snap.resistance) : null}
            lower={tab.kind === "option" ? lower : null}
          />
        )}
        {!ch.data && !ch.error && <ChartWait />}
        {found && (
          <div className="pointer-events-none absolute left-4 top-8 z-10">
            <OptionStats q={found.q} oi={oiChange(found.q, prevOi)} />
          </div>
        )}
      </div>
      {tab.kind === "option" && (
        <div className="flex flex-none flex-wrap items-center gap-2.5 border-t border-f-ln px-2.5 py-2">
          <span className="text-xs text-f-mu">
            {expiryLong(snap.expiries.find((e) => e.date === tab.expiry) ?? { date: tab.expiry, days: 0, monthly: false })}
          </span>
          <span className="ml-auto" />
          <span className={`${NUM} text-[13px]`}>1 lot · {snap.lot_size}</span>
          {found && <span className={`${NUM} text-xs text-f-mu`}>≈ ₹{f0(Number(found.q.ltp) * snap.lot_size)}</span>}
          <TradeButtons />
        </div>
      )}
    </div>
  );
}

function ToolButton({ on, onClick, title, children }: { on: boolean; onClick: () => void; title: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={title}
      aria-pressed={on}
      onClick={onClick}
      className={`grid h-8 min-w-8 place-items-center rounded-lg border px-2 text-xs font-bold transition-colors ${
        on ? "border-f-am bg-f-am text-[#111]" : "border-f-ln text-f-mu hover:border-f-ln2 hover:text-f-tx"
      }`}
    >
      {children}
    </button>
  );
}

const TONE = { side: "", down: "rgba(120,130,150,.24)", amber: "rgba(245,179,1,.24)", up: "rgba(34,197,94,.24)", dn: "rgba(239,68,68,.24)" };

function ChainPanel({
  snap,
  prevOi,
  activeToken,
  onPick,
  onExpiry,
}: {
  snap: LiveSnapshot;
  prevOi: PrevOi | undefined;
  activeToken: string | null;
  onPick: (side: Side, strike: string, token: string) => void;
  onExpiry: (e: string) => void;
}) {
  const [mode, setMode] = useState<HeatMode>("oi");
  const spot = Number(snap.spot.ltp);
  const sc = useMemo(() => heatScale(snap.rows, prevOi), [snap.rows, prevOi]);
  const at = spotIndex(snap.rows, spot);

  const metric = (q: OptionSide) => {
    if (mode === "oi") return compact(q.oi);
    if (mode === "iv") return fixed(q.iv, 2);
    if (mode === "px") return <Signed value={Number(q.change_pct ?? 0)}>{pc(q.change_pct)}</Signed>;
    const c = oiChange(q, prevOi);
    return c ? <Signed value={c.chg}>{sg(c.chg, 0)}</Signed> : "—";
  };

  const cell = (side: Side, strike: string, q: OptionSide | null) => {
    const h = heat(mode, q, prevOi, sc);
    const color = h.tone === "side" ? (side === "ce" ? "rgba(255,122,89,.24)" : "rgba(25,195,160,.24)") : TONE[h.tone];
    const on = !!q && q.token === activeToken;
    return (
      <td
        className={`relative h-[42px] border-b border-f-pn2 p-0 transition-colors ${q ? "cursor-pointer hover:bg-[#111a2b]" : ""} ${
          itm(side, strike, spot) ? "bg-f-am/[.035]" : ""
        } ${on ? "shadow-[inset_0_0_0_1.5px_#f5b301]" : ""}`}
        onClick={() => q && onPick(side, strike, q.token)}
        data-testid={`chain-${side}-${Number(strike)}`}
      >
        <i
          className={`absolute bottom-[7px] top-[7px] rounded transition-[width] duration-500 ${side === "ce" ? "right-0" : "left-0"}`}
          style={{ width: `${(h.width * 100).toFixed(1)}%`, background: color }}
        />
        {q ? (
          <div className={`relative z-[1] flex flex-col px-2.5 text-[13px] leading-tight ${side === "ce" ? "items-end" : "items-start"}`}>
            <Flash value={Number(q.ltp)} className="font-semibold">
              {f2(q.ltp)}
            </Flash>
            <small className="font-fmono text-[10px] text-f-z">{metric(q)}</small>
          </div>
        ) : (
          <div className="relative z-[1] px-2.5 text-center text-f-z">—</div>
        )}
      </td>
    );
  };

  return (
    <div className="flex min-h-0 flex-col overflow-hidden rounded-[10px] border border-f-ln bg-f-pn" data-testid="fno-chain">
      <div className="flex flex-none items-center justify-between gap-2 border-b border-f-ln px-2.5 py-2">
        <select
          aria-label="Expiry"
          value={snap.expiry}
          onChange={(e) => onExpiry(e.target.value)}
          className="rounded-md border border-f-ln bg-f-pn2 px-1.5 py-1 text-xs font-semibold text-f-tx"
        >
          {snap.expiries.map((e) => (
            <option key={e.date} value={e.date}>
              {expiryLong(e)}
            </option>
          ))}
        </select>
        <div className="flex gap-0.5 rounded-[7px] bg-f-pn2 p-0.5" role="group" aria-label="Bar behind the price">
          {(Object.keys(HEAT_LABEL) as HeatMode[]).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={mode === k}
              onClick={() => setMode(k)}
              className={`rounded-[5px] px-2 py-1 text-[11px] font-bold transition-colors ${mode === k ? "bg-f-am text-[#111]" : "text-f-mu hover:text-f-tx"}`}
            >
              {HEAT_LABEL[k]}
            </button>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full table-fixed border-collapse">
          <thead>
            <tr className="sticky top-0 z-[4] bg-f-pn text-[10px] font-semibold uppercase tracking-[.06em] text-f-z">
              <th className="px-2.5 py-1.5 text-right text-f-ce">Call</th>
              <th className="w-[86px] py-1.5">Strike</th>
              <th className="px-2.5 py-1.5 text-left text-f-pe">Put</th>
            </tr>
          </thead>
          <tbody>
            {snap.rows.map((r, i) => (
              <Fragment key={r.strike}>
                {i === at && <SpotRow spot={snap.spot.ltp} />}
                <tr>
                  {cell("ce", r.strike, r.ce)}
                  <td className={`w-[86px] border-b border-f-pn2 bg-f-pn2 text-center text-[13px] font-bold ${NUM}`}>{f0(r.strike)}</td>
                  {cell("pe", r.strike, r.pe)}
                </tr>
              </Fragment>
            ))}
            {at === snap.rows.length && <SpotRow spot={snap.spot.ltp} />}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function SpotRow({ spot }: { spot: string }) {
  return (
    <tr aria-label="Nifty now">
      <td colSpan={3} className="relative h-0 border-0 p-0">
        <div className="absolute inset-x-0 top-0 z-[3] border-t-[1.5px] border-f-tx">
          <span className="absolute left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-f-tx px-2.5 py-px font-fmono text-[11px] font-bold text-f-bg">
            {f2(spot)}
          </span>
        </div>
      </td>
    </tr>
  );
}

export function DesktopLive({ snap, prevOi, updatedAt, now, live, failed, slowed, onExpiry }: LiveProps) {
  const [tabs, setTabs] = useState<ChartTab[]>([{ kind: "index" }]);
  const [active, setActive] = useState(0);
  const [full, setFull] = useState(false);
  const tab = tabs[active];
  const stale = isStale(updatedAt, now, live);

  return (
    <div className={`flex h-[calc(100dvh-46px)] min-h-[600px] flex-col ${stale ? "[&_.font-fmono]:opacity-60" : ""}`}>
      <Strip snap={snap} />
      <StaleBar updatedAt={updatedAt} now={now} live={live} failed={failed} slowed={slowed} />
      <div
        className="grid min-h-0 flex-1 p-2.5 transition-[grid-template-columns,gap] duration-300"
        style={{ gridTemplateColumns: full ? "minmax(0,1fr) 0px" : "minmax(0,1fr) 360px", gap: full ? 0 : 10 }}
      >
        <ChartPanel
          snap={snap}
          prevOi={prevOi}
          tabs={tabs}
          active={active}
          setActive={setActive}
          close={(i) => {
            const r = closeTab(tabs, active, i);
            setTabs(r.tabs);
            setActive(r.active);
          }}
          full={full}
          setFull={setFull}
          updatedAt={updatedAt}
          live={live}
        />
        <ChainPanel
          snap={snap}
          prevOi={prevOi}
          activeToken={tab?.kind === "option" ? tab.token : null}
          onExpiry={onExpiry}
          onPick={(side, strike, token) => {
            const r = openTab(tabs, { kind: "option", token, strike, side, expiry: snap.expiry });
            setTabs(r.tabs);
            setActive(r.active);
          }}
        />
      </div>
    </div>
  );
}
