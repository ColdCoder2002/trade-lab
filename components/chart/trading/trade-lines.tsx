"use client";

/** Paper orders and positions drawn on the chart (TradingView style): a line per price with a label box
 * "tag | qty | Rs P&L | ✕" and a price tag on the axis. Drag a pending line to modify it; ✕ cancels it. */

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { LineStyle, type IChartApi, type IPriceLine, type ISeriesApi, type MouseEventParams, type SeriesType } from "lightweight-charts";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";

import { PAPER_KEY, usePaper } from "@/components/paper/use-paper";
import { useTicket } from "@/components/paper/ticket-provider";
import { useToast } from "@/components/paper/toasts";
import { endpoints } from "@/lib/api";
import { rupees } from "@/lib/format";
import { chartLines, dragChanges, pnlAt, quickOrders, snapTick, type ChartLine, type LineAction, type LineKind } from "@/lib/paper/chart-lines";
import type { PaperOrder } from "@/lib/paper/types";

const COLOR: Record<LineKind, string> = {
  entry: "#3b82f6",
  position: "#3b82f6",
  target: "#16a34a",
  stop: "#f97316",
  exit: "#a855f7",
};

type Props = {
  symbol: string;
  ltp?: string;
  chartRef: RefObject<IChartApi | null>;
  seriesRef: RefObject<ISeriesApi<SeriesType> | null>;
  /** A drawing tool is active: no "+" button then. */
  drawing: boolean;
};

type Drag = { key: string; price: number };

export function TradeLines({ symbol, ltp, chartRef, seriesRef, drawing }: Props) {
  const snap = usePaper();
  const qc = useQueryClient();
  const toast = useToast();
  const ticket = useTicket();
  const baseLines = useMemo(() => chartLines(snap.data, symbol), [snap.data, symbol]);
  const [drag, setDrag] = useState<Drag | null>(null);
  // Where a line was dropped, held until the server answers so it does not jump back.
  const [held, setHeld] = useState<Record<string, number>>({});
  const [confirm, setConfirm] = useState<string | null>(null);
  const [plus, setPlus] = useState<{ y: number; price: number } | null>(null);
  const [menu, setMenu] = useState<{ y: number; price: number } | null>(null);
  const lines = useMemo(
    () => baseLines.map((l) => (drag?.key === l.key ? { ...l, price: drag.price } : held[l.key] !== undefined ? { ...l, price: held[l.key] } : l)),
    [baseLines, drag, held],
  );

  const labels = useRef(new Map<string, HTMLDivElement>());
  const plusRef = useRef<HTMLDivElement>(null);
  const overPlus = useRef(false);
  const linesRef = useRef(lines);
  useEffect(() => {
    linesRef.current = lines;
  });

  const done = (key: string) =>
    setHeld((h) => {
      const next = { ...h };
      delete next[key];
      return next;
    });
  const fail = (e: unknown) => toast({ title: "Not changed", body: (e as Error).message, tone: "bad" });

  const move = useMutation({
    mutationFn: ({ line, price }: { line: ChartLine; price: number }) => {
      const d = line.drag;
      if (!d) throw new Error("This line cannot move.");
      return endpoints.paperModify(d.order.id, dragChanges(d.order, d.field, price));
    },
    onSuccess: async (_o, { line, price }) => {
      await qc.invalidateQueries({ queryKey: PAPER_KEY });
      toast({ title: `${line.tag} moved to ${rupees(price)}`, tone: "info" });
    },
    onError: fail,
    onSettled: (_o, _e, { line }) => done(line.key),
  });
  const act = useMutation({
    mutationFn: (a: Exclude<LineAction, { type: "sell" }>) => {
      if (a.type === "cancel") return endpoints.paperCancel(a.orderId);
      if (a.type === "clear") return endpoints.paperModify(a.orderId, a.field === "target" ? { clear_target: true } : { clear_stop: true });
      return endpoints.paperExit(symbol, a.product);
    },
    onSuccess: async (_o, a) => {
      await qc.invalidateQueries({ queryKey: PAPER_KEY });
      toast({ title: a.type === "exit" ? "Exit order placed" : a.type === "clear" ? `${a.field === "target" ? "Target" : "Stop-loss"} removed` : "Order cancelled", tone: "info" });
    },
    onError: fail,
  });

  // Axis price tags (native price lines) and label positions, kept in step with scrolling and zooming.
  useEffect(() => {
    const made = new Map<string, { line: IPriceLine; price: number; color: string; dashed: boolean }>();
    let owner: ISeriesApi<SeriesType> | null = null;
    let raf = 0;
    const clear = () => {
      for (const m of made.values()) {
        try {
          owner?.removePriceLine(m.line);
        } catch {
          // The series is already gone with its lines.
        }
      }
      made.clear();
    };
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const c = chartRef.current;
      const s = seriesRef.current;
      if (s !== owner) {
        clear();
        owner = s;
      }
      if (!c || !s) return;
      const want = linesRef.current;
      const keys = new Set(want.map((l) => l.key));
      for (const [k, m] of made) {
        if (keys.has(k)) continue;
        s.removePriceLine(m.line);
        made.delete(k);
      }
      let height = 0;
      let axis = 0;
      try {
        height = c.panes()[0]?.getHeight() ?? 0;
        axis = c.priceScale("right").width();
      } catch {
        return;
      }
      for (const l of want) {
        const color = COLOR[l.kind];
        const m = made.get(l.key);
        if (!m) {
          const line = s.createPriceLine({ price: l.price, color, lineWidth: 1, lineStyle: l.pending ? LineStyle.Dashed : LineStyle.Solid, axisLabelVisible: true, axisLabelTextColor: "#ffffff", title: "" });
          made.set(l.key, { line, price: l.price, color, dashed: l.pending });
        } else if (m.price !== l.price || m.color !== color || m.dashed !== l.pending) {
          m.line.applyOptions({ price: l.price, color, lineStyle: l.pending ? LineStyle.Dashed : LineStyle.Solid });
          Object.assign(m, { price: l.price, color, dashed: l.pending });
        }
        const el = labels.current.get(l.key);
        if (!el) continue;
        const y = s.priceToCoordinate(l.price);
        el.style.visibility = y === null || height < 30 ? "hidden" : "visible";
        if (y === null) continue;
        // Off-screen lines stay pinned to the top / bottom edge with an arrow.
        const off = y < 11 ? "up" : y > height - 11 ? "down" : "";
        if (el.dataset.off !== off) el.dataset.off = off;
        el.style.transform = `translate(0, ${Math.round(Math.min(Math.max(y, 11), height - 11) - 11)}px)`;
        el.style.right = `${axis + 56}px`;
      }
      if (plusRef.current) plusRef.current.style.right = `${axis + 2}px`;
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      clear();
    };
  }, [chartRef, seriesRef]);

  // "+" next to the price axis follows the crosshair (mouse only).
  useEffect(() => {
    // The parent creates the chart after this effect runs, so wait a frame for it.
    let c: IChartApi | null = null;
    let wait = 0;
    let hide = 0;
    const onMove = (p: MouseEventParams) => {
      const s = seriesRef.current;
      const y = p.point?.y;
      if (!s || y === undefined) {
        window.clearTimeout(hide);
        hide = window.setTimeout(() => !overPlus.current && setPlus(null), 700);
        return;
      }
      const price = s.coordinateToPrice(y);
      if (price === null || price <= 0) return;
      window.clearTimeout(hide);
      setPlus({ y, price: snapTick(price) });
    };
    const attach = () => {
      c = chartRef.current;
      if (c) c.subscribeCrosshairMove(onMove);
      else wait = requestAnimationFrame(attach);
    };
    attach();
    return () => {
      cancelAnimationFrame(wait);
      window.clearTimeout(hide);
      try {
        c?.unsubscribeCrosshairMove(onMove);
      } catch {
        // The chart was removed first.
      }
    };
  }, [chartRef, seriesRef]);

  function startDrag(e: React.PointerEvent, line: ChartLine) {
    if (e.button !== 0) return;
    e.stopPropagation();
    const s = seriesRef.current;
    const box = (e.currentTarget as HTMLElement).offsetParent?.getBoundingClientRect();
    if (!s || !box) return;
    const startY = e.clientY;
    let moved = false;
    let last = line.price;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const onMove = (ev: PointerEvent) => {
      if (!line.drag) return;
      if (!moved && Math.abs(ev.clientY - startY) < 4) return;
      moved = true;
      const p = s.coordinateToPrice(ev.clientY - box.top);
      if (p === null || p <= 0) return;
      last = snapTick(p);
      setDrag({ key: line.key, price: last });
    };
    const onUp = () => {
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
      setDrag(null);
      if (moved) {
        if (last !== line.price) {
          setHeld((h) => ({ ...h, [line.key]: last }));
          move.mutate({ line: baseLines.find((b) => b.key === line.key) ?? line, price: last });
        }
        return;
      }
      const o = line.order;
      if (o && (o.role === "ENTRY" || o.role === "EXIT") && line.kind !== "target" && line.kind !== "stop") ticket.modify(o);
    };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
  }

  function onX(e: React.MouseEvent, line: ChartLine) {
    e.stopPropagation();
    const a = line.action;
    if (a.type === "exit") setConfirm(line.key);
    else if (a.type === "sell") ticket.open({ symbol, side: "sell", product: a.product, qty: a.qty, source: "chart" });
    else act.mutate(a);
  }

  const n = Number(ltp);
  return (
    <div className="pointer-events-none absolute inset-0 z-[11] overflow-hidden" aria-label="Paper orders on chart">
      {lines.map((l) => (
        <LineLabel
          key={l.key}
          line={l}
          dragging={drag?.key === l.key}
          busy={held[l.key] !== undefined}
          confirming={confirm === l.key}
          marketOpen={snap.data?.market_open ?? false}
          setRef={(el) => {
            if (el) labels.current.set(l.key, el);
            else labels.current.delete(l.key);
          }}
          onDown={(e) => startDrag(e, l)}
          onX={(e) => onX(e, l)}
          onConfirm={(yes) => {
            setConfirm(null);
            if (yes && l.action.type === "exit") act.mutate(l.action);
          }}
        />
      ))}
      {!drawing && (plus || menu) && (
        <div
          ref={plusRef}
          className="pointer-events-auto absolute hidden [@media(hover:hover)]:block"
          style={{ top: (menu ?? plus)!.y - 9, right: 60 }}
          onPointerEnter={() => {
            overPlus.current = true;
          }}
          onPointerLeave={() => {
            overPlus.current = false;
            if (!menu) setPlus(null);
          }}
        >
          <button
            type="button"
            aria-label={`Place an order at ${(menu ?? plus)!.price.toFixed(2)}`}
            title="Place an order at this price"
            onClick={() => setMenu(menu ? null : plus)}
            className="grid h-[18px] w-[18px] place-items-center rounded-sm bg-zinc-700 text-xs font-bold leading-none text-white shadow hover:bg-sky-600"
          >
            +
          </button>
          {menu && (
            <div role="menu" className="absolute right-6 top-0 w-48 overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 py-1 text-sm shadow-2xl">
              <p className="px-3 py-1 text-xs text-zinc-400">@ {rupees(menu.price)}</p>
              {quickOrders(menu.price, Number.isFinite(n) && n > 0 ? n : null).map((q) => (
                <button
                  key={q.label}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const p = menu.price.toFixed(2);
                    ticket.open({ symbol, side: q.side, kind: q.kind, ...(q.kind === "LIMIT" ? { price: p } : { trigger: p }), source: "chart" });
                    setMenu(null);
                  }}
                  className={`block w-full px-3 py-1.5 text-left hover:bg-zinc-800 ${q.side === "buy" ? "text-emerald-400" : "text-red-400"}`}
                >
                  {q.label} {menu.price.toFixed(2)}
                </button>
              ))}
              <button type="button" role="menuitem" onClick={() => setMenu(null)} className="block w-full px-3 py-1.5 text-left text-zinc-400 hover:bg-zinc-800">
                Cancel
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

type LabelProps = {
  line: ChartLine;
  dragging: boolean;
  busy: boolean;
  confirming: boolean;
  marketOpen: boolean;
  setRef: (el: HTMLDivElement | null) => void;
  onDown: (e: React.PointerEvent) => void;
  onX: (e: React.MouseEvent) => void;
  onConfirm: (yes: boolean) => void;
};

function LineLabel({ line, dragging, busy, confirming, marketOpen, setRef, onDown, onX, onConfirm }: LabelProps) {
  const color = COLOR[line.kind];
  const pnl = line.pnl !== null ? Number(line.pnl) : pnlAt(line, line.price);
  const tone = pnl === null ? "" : pnl >= 0 ? "text-emerald-400" : "text-red-400";
  const what = describe(line.order, line);
  return (
    <div
      ref={setRef}
      className={`group pointer-events-auto absolute top-0 flex h-[22px] select-none items-stretch overflow-hidden rounded border bg-zinc-950 text-xs font-medium shadow-lg [touch-action:none] ${line.drag ? (dragging ? "cursor-grabbing" : "cursor-ns-resize") : "cursor-default"} ${busy ? "opacity-60" : ""}`}
      style={{ borderColor: color, visibility: "hidden" }}
      onPointerDown={onDown}
      title={what}
      aria-label={what}
      data-line={line.kind}
    >
      <span className="flex items-center px-1.5 text-white" style={{ background: color }}>
        <span className="hidden group-data-[off=up]:inline">↑&nbsp;</span>
        <span className="hidden group-data-[off=down]:inline">↓&nbsp;</span>
        {line.tag}
      </span>
      <span className="flex items-center border-r px-1.5 tabular-nums text-zinc-100" style={{ borderColor: color }}>
        {line.qty}
      </span>
      {pnl !== null && (
        <span className={`flex items-center border-r px-1.5 tabular-nums ${tone}`} style={{ borderColor: color }}>
          {rupees(pnl, true)}
        </span>
      )}
      {dragging && <span className="flex items-center border-r px-1.5 tabular-nums text-zinc-300" style={{ borderColor: color }}>@ {line.price.toFixed(2)}</span>}
      {confirming ? (
        <span className="flex items-center gap-1 px-1.5 text-zinc-200">
          {marketOpen ? "Exit at market?" : "Exit at next open?"}
          <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={() => onConfirm(true)} className="rounded bg-red-600 px-1.5 text-white hover:bg-red-500">
            Exit
          </button>
          <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={() => onConfirm(false)} className="rounded px-1 text-zinc-400 hover:text-white">
            Keep
          </button>
        </span>
      ) : (
        <button
          type="button"
          aria-label={line.action.type === "exit" ? "Exit position" : line.action.type === "sell" ? "Sell today's shares" : line.action.type === "clear" ? `Remove ${line.tag}` : "Cancel order"}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={onX}
          className="flex items-center px-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white"
        >
          ✕
        </button>
      )}
    </div>
  );
}

function describe(o: PaperOrder | null, l: ChartLine): string {
  if (l.kind === "position") return `${l.tag} position ${l.qty} @ avg ${l.price.toFixed(2)}`;
  const leg = l.kind === "target" ? "Target" : l.kind === "stop" ? "Stop-loss" : l.tag;
  const tail = l.drag ? " · drag to move" : "";
  return `${leg} ${o ? `${o.side} ${o.qty}` : ""} @ ${l.price.toFixed(2)}${tail}`;
}
