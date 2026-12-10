"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";

import type { Action } from "@/components/fno/desk/order-box";
import { Flash, Signed } from "@/components/fno/live/bits";
import {
  COLUMNS,
  COLUMNS_KEY,
  DEFAULT_COLUMNS,
  oiBar,
  oiMax,
  parseColumns,
  strikePcr,
  toggleColumn,
  type ColumnKey,
} from "@/lib/fno/chain-view";
import {
  compact,
  expiryLong,
  f0,
  f2,
  fixed,
  itm,
  oiChange,
  pc,
  spotIndex,
  type ChainRow,
  type LiveSnapshot,
  type OptionSide,
  type PrevOi,
  type Side,
} from "@/lib/fno/live";

const NUM = "font-fmono tabular-nums";
const STRIKE_W = 92;
const LTP_W = 108;
const COL_W = 66;
const OI_TIP = "Light bar: OI from before today · solid end: added today · dashed end: cut today";
const FILL = { ce: "248,113,113", pe: "52,211,153" };

function useColumns() {
  const [cols, setCols] = useState<ColumnKey[]>(DEFAULT_COLUMNS);
  useEffect(() => {
    let saved = DEFAULT_COLUMNS;
    try {
      saved = parseColumns(localStorage.getItem(COLUMNS_KEY));
    } catch {}
    const raf = requestAnimationFrame(() => setCols(saved));
    return () => cancelAnimationFrame(raf);
  }, []);
  const toggle = (k: ColumnKey) =>
    setCols((c) => {
      const next = toggleColumn(c, k);
      try {
        localStorage.setItem(COLUMNS_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  return { cols, toggle };
}

type Hover = { row: ChainRow; top: number; left: number };

/** Desktop option chain: OI bars that show today's build-up, support / resistance marks,
 * a details box on hover, chosen columns and Buy / Sell on each price. */
export function DeskChain({
  snap,
  prevOi,
  activeToken,
  onPick,
  onTrade,
  onExpiry,
}: {
  snap: LiveSnapshot;
  prevOi: PrevOi | undefined;
  activeToken: string | null;
  onPick: (side: Side, strike: string, token: string) => void;
  onTrade: (side: Side, strike: string, token: string, action: Action) => void;
  onExpiry: (e: string) => void;
}) {
  const { cols, toggle } = useColumns();
  const [hover, setHover] = useState<Hover | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const { ref: panRef, update: panUpdate, by: panBy, left: canLeft, right: canRight, up: canUp, down: canDown, byY: panByY } = useSidePan(cols.length, snap.expiry);
  const spot = Number(snap.spot.ltp);
  const max = useMemo(() => oiMax(snap.rows, prevOi), [snap.rows, prevOi]);
  const at = spotIndex(snap.rows, spot);
  const support = snap.support === null ? null : Number(snap.support);
  const resist = snap.resistance === null ? null : Number(snap.resistance);
  const minW = STRIKE_W + 2 * (LTP_W + cols.length * COL_W);
  const ceCols = [...cols].reverse();

  const value = (k: ColumnKey, side: Side, q: OptionSide | null) => {
    if (!q) return <span className="text-f-z">—</span>;
    if (k === "oi") return <OiCell q={q} side={side} prevOi={prevOi} max={max} />;
    if (k === "chg") {
      const c = oiChange(q, prevOi);
      return c ? <Signed value={c.chg}>{compactSigned(c.chg)}</Signed> : <span className="text-f-z">—</span>;
    }
    if (k === "vol") return <span className={NUM}>{compact(q.volume)}</span>;
    if (k === "iv") return <span className={NUM}>{fixed(q.iv, 1)}</span>;
    if (k === "delta") return <span className={NUM}>{fixed(q.delta, 2)}</span>;
    return <Signed value={Number(q.change_pct ?? 0)}>{pc(q.change_pct)}</Signed>;
  };

  const cells = (side: Side, row: ChainRow) => {
    const q = side === "ce" ? row.ce : row.pe;
    const list = side === "ce" ? ceCols : cols;
    const tint = itm(side, row.strike, spot) ? "bg-f-am/[.04]" : "";
    const data = list.map((k) => (
      <td
        key={k}
        className={`relative h-[40px] border-b border-f-pn2 px-1.5 text-[12px] ${tint} ${side === "ce" ? "text-right" : "text-left"} ${k === "oi" ? "p-0" : ""}`}
        data-testid={k === "oi" ? `oi-${side}-${Number(row.strike)}` : undefined}
      >
        {value(k, side, q)}
      </td>
    ));
    const price = <PriceCell key="ltp" side={side} row={row} q={q} tint={tint} on={!!q && q.token === activeToken} onPick={onPick} onTrade={onTrade} />;
    return side === "ce" ? [...data, price] : [price, ...data];
  };

  return (
    <div ref={box} className="relative flex min-h-0 flex-col overflow-hidden bg-f-pn" data-testid="fno-chain">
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
        <ColumnPicker cols={cols} onToggle={toggle} />
      </div>
      <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={panRef} onScroll={panUpdate} className="fno-noscroll min-h-0 flex-1 overflow-auto" onMouseLeave={() => setHover(null)}>
        <table className="w-full table-fixed border-collapse" style={{ minWidth: minW }}>
          <colgroup>
            {ceCols.map((k) => (
              <col key={`c${k}`} style={{ width: k === "oi" ? COL_W + 24 : COL_W }} />
            ))}
            <col style={{ width: LTP_W }} />
            <col style={{ width: STRIKE_W }} />
            <col style={{ width: LTP_W }} />
            {cols.map((k) => (
              <col key={`p${k}`} style={{ width: k === "oi" ? COL_W + 24 : COL_W }} />
            ))}
          </colgroup>
          <thead>
            <tr className="sticky top-0 z-[4] bg-f-pn text-[10px] font-medium uppercase tracking-[.08em] text-f-z">
              {ceCols.map((k) => (
                <th key={k} className="px-1.5 py-1.5 text-right" title={k === "oi" ? OI_TIP : undefined}>
                  {label(k)}
                </th>
              ))}
              <th className="px-1.5 py-1.5 text-right text-f-ce">Call</th>
              <th className="py-1.5">Strike</th>
              <th className="px-1.5 py-1.5 text-left text-f-pe">Put</th>
              {cols.map((k) => (
                <th key={k} className="px-1.5 py-1.5 text-left" title={k === "oi" ? OI_TIP : undefined}>
                  {label(k)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {snap.rows.map((r, i) => {
              const k = Number(r.strike);
              return (
                <Fragment key={r.strike}>
                  {i === at && <SpotRow spot={snap.spot.ltp} span={3 + 2 * cols.length} />}
                  <tr
                    className="hover:[&>td]:bg-f-pn2/70"
                    onMouseEnter={(e) => {
                      const top = e.currentTarget.getBoundingClientRect().top;
                      setHover({ row: r, top, left: box.current?.getBoundingClientRect().left ?? 0 });
                    }}
                  >
                    {cells("ce", r)}
                    <td className={`border-b border-f-pn2 bg-f-pn2 text-center ${NUM}`}>
                      <div className="flex items-center justify-center gap-1 text-[13.5px] font-extrabold">
                        {k === resist && <Mark tone="ce" title="Resistance: most call OI">R</Mark>}
                        {f0(r.strike)}
                        {k === support && <Mark tone="pe" title="Support: most put OI">S</Mark>}
                      </div>
                      <div className="text-[10px] font-normal text-f-z">PCR {fixed(strikePcr(r), 2)}</div>
                    </td>
                    {cells("pe", r)}
                  </tr>
                </Fragment>
              );
            })}
            {at === snap.rows.length && <SpotRow spot={snap.spot.ltp} span={3 + 2 * cols.length} />}
          </tbody>
        </table>
      </div>
      {canLeft && <PanButton dir={-1} onClick={() => panBy(-1)} />}
      {canRight && <PanButton dir={1} onClick={() => panBy(1)} />}
      {canUp && <RowButton dir={-1} onClick={() => panByY(-1)} />}
      {canDown && <RowButton dir={1} onClick={() => panByY(1)} />}
      </div>
      {hover && <Details row={hover.row} top={hover.top} left={hover.left} prevOi={prevOi} />}
    </div>
  );
}

/** The chain scrolls without scrollbars: it opens centred on the strike column and on the
 * Nifty line, and shows an arrow on each side that has more to see. */
function useSidePan(nCols: number, expiry: string) {
  const ref = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ left: false, right: false, up: false, down: false });
  const update = () => {
    const el = ref.current;
    if (!el) return;
    const next = {
      left: el.scrollLeft > 2,
      right: el.scrollLeft + el.clientWidth < el.scrollWidth - 2,
      up: el.scrollTop > 2,
      down: el.scrollTop + el.clientHeight < el.scrollHeight - 2,
    };
    setEdge((e) => (e.left === next.left && e.right === next.right && e.up === next.up && e.down === next.down ? e : next));
  };
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [nCols]);
  // a new expiry opens with the Nifty line in the middle
  useEffect(() => {
    const el = ref.current;
    const spot = el?.querySelector<HTMLElement>('[aria-label="Nifty now"]');
    if (!el || !spot) return;
    el.scrollTop = spot.offsetTop - el.clientHeight / 2;
    update();
  }, [expiry]);
  const by = (dir: number) => ref.current?.scrollBy({ left: dir * Math.max(120, (ref.current?.clientWidth ?? 0) * 0.6), behavior: "smooth" });
  const byY = (dir: number) => ref.current?.scrollBy({ top: dir * Math.max(120, (ref.current?.clientHeight ?? 0) * 0.6), behavior: "smooth" });
  return { ref, update, by, byY, ...edge };
}

function RowButton({ dir, onClick }: { dir: -1 | 1; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={dir < 0 ? "Show strikes above" : "Show strikes below"}
      title={dir < 0 ? "Strikes above" : "Strikes below"}
      className={`absolute left-1/2 z-[5] grid h-5 w-10 -translate-x-1/2 place-items-center rounded-full border border-f-ln2 bg-f-pn/80 text-f-mu opacity-70 shadow-lg backdrop-blur transition-opacity hover:text-f-tx hover:opacity-100 ${dir < 0 ? "top-7" : "bottom-1"}`}
    >
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden>
        <path d={dir < 0 ? "m6 15 6-6 6 6" : "m6 9 6 6 6-6"} />
      </svg>
    </button>
  );
}

function PanButton({ dir, onClick }: { dir: -1 | 1; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={dir < 0 ? "Show call columns" : "Show put columns"}
      title={dir < 0 ? "More call columns" : "More put columns"}
      className={`absolute top-1/2 z-[5] grid h-14 w-6 -translate-y-1/2 place-items-center rounded-md border border-f-ln2 bg-f-pn/90 text-lg text-f-mu shadow-lg backdrop-blur hover:text-f-tx ${dir < 0 ? "left-1" : "right-1"}`}
    >
      {dir < 0 ? "‹" : "›"}
    </button>
  );
}

function label(k: ColumnKey): string {
  return COLUMNS.find((c) => c.key === k)?.label ?? k;
}

function compactSigned(v: number): string {
  return `${v >= 0 ? "+" : ""}${compact(v)}`;
}

function Mark({ tone, title, children }: { tone: Side; title: string; children: React.ReactNode }) {
  return (
    <span title={title} className={`rounded px-1 text-[10px] font-bold leading-4 text-white ${tone === "ce" ? "bg-f-ce" : "bg-f-pe"}`}>
      {children}
    </span>
  );
}

/** OI with its bar: yesterday's part, today's new part (solid) and today's closed part (hollow). */
function OiCell({ q, side, prevOi, max }: { q: OptionSide; side: Side; prevOi: PrevOi | undefined; max: number }) {
  const b = oiBar(q, prevOi, max);
  const rgb = FILL[side];
  const edge = side === "ce" ? "right-0 flex-row-reverse" : "left-0";
  const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
  return (
    <div className="relative h-full">
      <div className={`absolute bottom-[8px] top-[8px] flex ${edge}`} style={{ width: "100%" }}>
        <i className="h-full rounded-sm transition-[width] duration-700" style={{ width: pct(b.base), background: `rgba(${rgb},.28)` }} />
        <i className="h-full rounded-sm transition-[width] duration-700" style={{ width: pct(b.added), background: `rgba(${rgb},.75)` }} />
        <i className="h-full rounded-sm border border-dashed transition-[width] duration-700" style={{ width: pct(b.cut), borderColor: `rgba(${rgb},.7)`, borderWidth: b.cut ? 1 : 0 }} />
      </div>
      <span className={`relative z-[1] flex h-full items-center px-1.5 text-[12px] font-semibold ${NUM} ${side === "ce" ? "justify-end" : ""}`}>{compact(q.oi)}</span>
    </div>
  );
}

function PriceCell({
  side,
  row,
  q,
  tint,
  on,
  onPick,
  onTrade,
}: {
  side: Side;
  row: ChainRow;
  q: OptionSide | null;
  tint: string;
  on: boolean;
  onPick: (side: Side, strike: string, token: string) => void;
  onTrade: (side: Side, strike: string, token: string, action: Action) => void;
}) {
  if (!q) return <td className={`border-b border-f-pn2 text-center text-f-z ${tint}`}>—</td>;
  const trade = (a: Action) => (e: React.MouseEvent) => {
    e.stopPropagation();
    onTrade(side, row.strike, q.token, a);
  };
  return (
    <td
      className={`group/p relative cursor-pointer border-b border-f-pn2 px-1.5 ${tint} ${on ? "shadow-[inset_0_0_0_1.5px_var(--color-f-am)]" : ""}`}
      onClick={() => onPick(side, row.strike, q.token)}
      title="Open the chart"
      data-testid={`chain-${side}-${Number(row.strike)}`}
    >
      <div className={`flex flex-col leading-tight ${side === "ce" ? "items-end" : "items-start"}`}>
        <Flash value={Number(q.ltp)} className="text-[13.5px] font-bold">
          {f2(q.ltp)}
        </Flash>
        <Signed value={Number(q.change_pct ?? 0)} className="text-[10px]">
          {pc(q.change_pct)}
        </Signed>
      </div>
      <div className={`absolute inset-y-0 z-[2] hidden items-center gap-0.5 group-hover/p:flex ${side === "ce" ? "left-0.5" : "right-0.5"}`}>
        <button type="button" aria-label={`Buy ${f0(row.strike)} ${side.toUpperCase()}`} onClick={trade("buy")} className="h-6 w-6 rounded bg-f-up text-[11px] font-bold text-white hover:brightness-110">
          B
        </button>
        <button type="button" aria-label={`Sell ${f0(row.strike)} ${side.toUpperCase()}`} onClick={trade("sell")} className="h-6 w-6 rounded bg-f-dn text-[11px] font-bold text-white hover:brightness-110">
          S
        </button>
      </div>
    </td>
  );
}

function SpotRow({ spot, span }: { spot: string; span: number }) {
  return (
    <tr aria-label="Nifty now">
      <td colSpan={span} className="relative h-0 border-0 p-0">
        <div className="absolute inset-x-0 top-0 z-[3] border-t-[1.5px] border-f-tx">
          <span className="absolute left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-f-tx px-2.5 py-px font-fmono text-[11px] font-bold text-f-bg">
            {f2(spot)}
          </span>
        </div>
      </td>
    </tr>
  );
}

function ColumnPicker({ cols, onToggle }: { cols: ColumnKey[]; onToggle: (k: ColumnKey) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="rounded-md border border-f-ln px-2 py-1 text-[11px] font-bold text-f-mu hover:text-f-tx"
      >
        Columns
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-[5]" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-8 z-[6] w-40 rounded-lg border border-f-ln2 bg-f-pn p-1.5 shadow-xl" role="menu">
            {COLUMNS.map((c) => (
              <label key={c.key} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-xs hover:bg-f-pn2">
                <input type="checkbox" checked={cols.includes(c.key)} onChange={() => onToggle(c.key)} className="accent-current" />
                {c.label}
              </label>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** Everything about one strike, shown next to the chain while the row is hovered. */
function Details({ row, top, left, prevOi }: { row: ChainRow; top: number; left: number; prevOi: PrevOi | undefined }) {
  const line = (name: string, f: (q: OptionSide) => React.ReactNode) => (
    <tr>
      <td className="py-0.5 pr-2 text-right">{row.ce ? f(row.ce) : "—"}</td>
      <td className="px-2 text-center text-[10px] uppercase tracking-[.05em] text-f-z">{name}</td>
      <td className="py-0.5 pl-2">{row.pe ? f(row.pe) : "—"}</td>
    </tr>
  );
  const chg = (q: OptionSide) => {
    const c = oiChange(q, prevOi);
    return c ? (
      <Signed value={c.chg}>
        {compactSigned(c.chg)} {c.pct === null ? "" : `(${pc(c.pct)})`}
      </Signed>
    ) : (
      "—"
    );
  };
  const prev = (q: OptionSide) => (prevOi?.available && prevOi.oi[q.token] !== undefined ? compact(prevOi.oi[q.token]) : "—");
  return (
    <div
      className="pointer-events-none fixed z-[60] w-[260px] rounded-lg border border-f-ln2 bg-f-pn p-2.5 text-xs shadow-2xl"
      style={{ top: Math.max(8, Math.min(top - 40, window.innerHeight - 260)), left: Math.max(8, left - 268) }}
      data-testid="strike-details"
    >
      <div className="mb-1.5 flex items-center justify-between">
        <b className="text-f-ce">CALL</b>
        <b className={NUM}>{f0(row.strike)}</b>
        <b className="text-f-pe">PUT</b>
      </div>
      <table className={`w-full ${NUM}`}>
        <tbody>
          {line("LTP", (q) => f2(q.ltp))}
          {line("OI", (q) => compact(q.oi))}
          {line("ΔOI", chg)}
          {line("Prev OI", prev)}
          {line("Volume", (q) => compact(q.volume))}
          {line("IV", (q) => fixed(q.iv, 2))}
          {line("Delta", (q) => fixed(q.delta, 2))}
          {line("Theta", (q) => fixed(q.theta, 2))}
        </tbody>
      </table>
      <div className="mt-1.5 border-t border-f-ln pt-1.5 text-center text-f-mu">
        Strike PCR <b className={`text-f-tx ${NUM}`}>{fixed(strikePcr(row), 2)}</b>
      </div>
    </div>
  );
}
