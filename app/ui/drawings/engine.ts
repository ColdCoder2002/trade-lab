/** Drawing engine for Lightweight Charts: one series primitive draws every drawing, and
 * pointer handlers on the chart box place, select, drag and erase them. */

import type {
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  ISeriesPrimitiveAxisView,
  Logical,
  PrimitiveHoveredItem,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from "lightweight-charts";

import { barStep, logicalToTime, timeToLogical } from "../../lib/drawings/coords";
import { dist, type Px } from "../../lib/drawings/geometry";
import type { Bars, View } from "../../lib/drawings/kit";
import { drawPrims, hitPrims } from "../../lib/drawings/prims";
import { toolByKind, type ToolDef } from "../../lib/drawings/tools";
import { ALL_SHOWN, DEFAULT_STYLE, newId, type Anchor, type CursorMode, type Drawing, type DrawingKind, type Magnet, type ToolKind } from "../../lib/drawings/types";
import type { IntervalGroup } from "../../lib/studies";

export type EngineBars = Bars;

export type EngineEvents = {
  /** A finished change (place, move, erase): save it and add an undo step. */
  commit: (list: Drawing[]) => void;
  select: (id: string | null) => void;
  /** Placement progress: clicks done so far (0 = idle). */
  progress: (placed: number) => void;
  /** The current tool finished one drawing (drop back to the cursor unless "stay"). */
  toolDone: () => void;
  /** A text tool was placed: open its editor. */
  created: (d: Drawing) => void;
};

type DrawTarget = Parameters<IPrimitivePaneRenderer["draw"]>[0];
type Hit = { id: string; handle: number | null; d: number };
type Drag = { id: string; handle: number | null; startL: number; startP: number; startPx: Px; orig: Anchor[]; moved: boolean };

const HANDLE_R = 5;
const HIT_TOL = 6;
const SCREEN = 1e6;
const FREE_SCROLL = { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: true };
const NO_DRAG_SCROLL = { mouseWheel: true, pressedMouseMove: false, horzTouchDrag: false, vertTouchDrag: false };

export class DrawingEngine implements ISeriesPrimitive<Time> {
  drawings: Drawing[] = [];
  tool: ToolKind | null = null;
  cursor: CursorMode = "cross";
  magnet: Magnet = "off";
  lockAll = false;
  hideAll = false;
  group: IntervalGroup = "days";
  selected: string | null = null;
  bg = "#ffffff";
  fmtPrice: (p: number) => string = (p) => p.toFixed(2);
  fmtTime: (t: number) => string = (t) => new Date(t * 1000).toISOString();
  /** Style for new drawings of each kind (last used, chosen emoji). */
  styleFor: (k: ToolKind) => Partial<Drawing["style"]> = () => ({});

  private chart: IChartApi | null = null;
  private series: ISeriesApi<SeriesType> | null = null;
  private requestUpdate: () => void = () => {};
  private bars: Bars = { times: [], open: [], high: [], low: [], close: [], volume: [] };
  private step = 86400;
  private hover: string | null = null;
  private preview: Drawing | null = null;
  private placed = 0;
  private downAt: Px | null = null;
  private lastClick = 0;
  private freeDown = false;
  private measure: Drawing | null = null;
  private drag: Drag | null = null;
  private priceViews: ISeriesPrimitiveAxisView[] = [];
  private timeViews: ISeriesPrimitiveAxisView[] = [];
  private readonly views: IPrimitivePaneView[];

  constructor(
    private readonly el: HTMLElement,
    private readonly on: EngineEvents,
  ) {
    const renderer: IPrimitivePaneRenderer = { draw: (t) => this.draw(t) };
    this.views = [{ zOrder: () => "top", renderer: () => renderer }];
    el.addEventListener("pointerdown", this.onDown, true);
    el.addEventListener("pointermove", this.onMove, true);
    el.addEventListener("pointerup", this.onUp, true);
    el.addEventListener("pointercancel", this.onUp, true);
  }

  destroy() {
    this.el.removeEventListener("pointerdown", this.onDown, true);
    this.el.removeEventListener("pointermove", this.onMove, true);
    this.el.removeEventListener("pointerup", this.onUp, true);
    this.el.removeEventListener("pointercancel", this.onUp, true);
    this.detachFromSeries();
  }

  // ---- wiring ----

  attachTo(chart: IChartApi, series: ISeriesApi<SeriesType>) {
    if (this.series === series) return;
    this.detachFromSeries();
    this.chart = chart;
    series.attachPrimitive(this);
  }

  private detachFromSeries() {
    try {
      this.series?.detachPrimitive(this);
    } catch {
      // The series was already removed with the chart.
    }
    this.series = null;
  }

  attached(p: SeriesAttachedParameter<Time>) {
    this.series = p.series as ISeriesApi<SeriesType>;
    this.requestUpdate = p.requestUpdate;
  }

  detached() {
    this.series = null;
    this.requestUpdate = () => {};
  }

  setBars(b: Bars) {
    this.bars = b;
    this.step = barStep(b.times);
    this.redraw();
  }

  /** Apply settings from React and redraw. */
  set(s: Partial<Pick<DrawingEngine, "drawings" | "tool" | "cursor" | "magnet" | "lockAll" | "hideAll" | "group" | "selected" | "bg">>) {
    const toolChanged = "tool" in s && s.tool !== this.tool;
    Object.assign(this, s);
    if (toolChanged) {
      this.cancel();
      this.chart?.applyOptions({ handleScroll: this.tool ? NO_DRAG_SCROLL : FREE_SCROLL });
    }
    if (this.selected && !this.drawings.some((d) => d.id === this.selected)) this.selected = null;
    this.redraw();
  }

  /** Esc: drop a half-placed drawing (a multi-point one with 2+ points is kept). Returns true if there was one. */
  cancel(): boolean {
    const had = !!this.preview || !!this.measure;
    if (this.preview && this.toolDef()?.clicks === "multi" && this.placed >= 2) {
      this.finishMulti();
      return true;
    }
    this.preview = null;
    this.measure = null;
    this.placed = 0;
    this.downAt = null;
    this.freeDown = false;
    this.on.progress(0);
    this.redraw();
    return had;
  }

  /** Enter / double-click: finish a Path, Polyline or Ghost Feed. */
  finishMulti() {
    if (!this.preview || this.placed < 2) return;
    this.preview.points = this.preview.points.slice(0, this.placed);
    this.finish();
  }

  private toolDef(): ToolDef | undefined {
    return this.tool ? toolByKind(this.tool) : undefined;
  }

  private redraw() {
    this.rebuildAxisViews();
    this.requestUpdate();
  }

  // ---- coordinates ----

  private paneSize() {
    if (!this.chart) return { w: 0, h: 0 };
    return { w: this.chart.timeScale().width(), h: this.chart.panes()[0]?.getHeight() ?? 0 };
  }

  private logicalOf = (t: number) => timeToLogical(this.bars.times, t, this.step);

  private toPx = (a: Anchor): Px => {
    const x = this.chart?.timeScale().logicalToCoordinate(this.logicalOf(a.t) as Logical) ?? null;
    const y = this.series?.priceToCoordinate(a.p) ?? null;
    return { x: x ?? -1e6, y: y ?? -1e6 };
  };

  private pxOf(d: Drawing): Px[] {
    if (toolByKind(d.kind)?.screen) {
      const { w, h } = this.paneSize();
      return d.points.map((a) => ({ x: (a.t / SCREEN) * w, y: (a.p / SCREEN) * h }));
    }
    return d.points.map(this.toPx);
  }

  /** Pointer → anchor, snapped to a bar (unless free-hand) and, with the magnet, to its O/H/L/C. */
  private anchorAt(pos: Px, tool?: ToolDef): Anchor | null {
    if (tool?.screen) {
      const { w, h } = this.paneSize();
      return { t: Math.round(Math.min(1, Math.max(0, pos.x / w)) * SCREEN), p: Math.round(Math.min(1, Math.max(0.0001, pos.y / h)) * SCREEN) };
    }
    const raw = this.chart?.timeScale().coordinateToLogical(pos.x);
    const p = this.series?.coordinateToPrice(pos.y);
    if (raw === null || raw === undefined || p === null || p === undefined) return null;
    const free = tool?.clicks === "free";
    const l = free ? raw : Math.round(raw);
    let price: number = p;
    const b = this.bars;
    if (!free && this.magnet !== "off" && l >= 0 && l < b.times.length && this.series) {
      let best: number = price;
      let bestD = Infinity;
      for (const v of [b.open[l], b.high[l], b.low[l], b.close[l]]) {
        const y = this.series.priceToCoordinate(v);
        if (y === null) continue;
        const d = Math.abs(y - pos.y);
        if (d < bestD) {
          bestD = d;
          best = v;
        }
      }
      if (this.magnet === "strong" || bestD <= 24) price = best;
    }
    return { t: logicalToTime(b.times, l, this.step), p: Math.round(price * 100) / 100 };
  }

  private view(): View {
    const { w, h } = this.paneSize();
    return {
      w,
      h,
      toPx: this.toPx,
      fmtPrice: this.fmtPrice,
      fmtTime: this.fmtTime,
      barsBetween: (t1, t2) => this.logicalOf(t2) - this.logicalOf(t1),
      bg: this.bg,
      bars: this.bars,
      logical: this.logicalOf,
      xOfL: (l) => this.chart?.timeScale().logicalToCoordinate(l as Logical) ?? -1e6,
      priceAt: (y) => this.series?.coordinateToPrice(y) ?? 0,
    };
  }

  private visible(): Drawing[] {
    if (this.hideAll) return [];
    return this.drawings.filter((d) => !d.hidden && d.show[this.group] && toolByKind(d.kind));
  }

  /** Points used for drawing (adds derived points while placing, e.g. the stop of a position). */
  private shapeOf(d: Drawing, v: View): Drawing {
    const tool = toolByKind(d.kind);
    if (d === this.preview && tool?.complete && typeof tool.clicks === "number" && d.points.length === tool.clicks) {
      return { ...d, points: tool.complete(d.points, v) };
    }
    return d;
  }

  // ---- drawing ----

  private draw(target: DrawTarget) {
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const v = { ...this.view(), w: mediaSize.width };
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, v.w, v.h);
      ctx.clip();
      const list = [...this.visible(), ...(this.preview ? [this.preview] : []), ...(this.measure ? [this.measure] : [])];
      for (const d0 of list) {
        const d = this.shapeOf(d0, v);
        const tool = toolByKind(d.kind);
        if (!tool) continue;
        const px = this.pxOf(d);
        try {
          drawPrims(ctx, tool.build(d, px, v), d.style, v.w + v.h);
        } catch {
          // A half-placed or odd drawing must never break the chart.
        }
        const show = d0.id === this.selected || d0.id === this.hover || d0 === this.preview;
        if (show && tool.handles !== false && !tool.temp) this.drawHandles(ctx, d, px);
      }
      ctx.restore();
    });
  }

  private drawHandles(ctx: CanvasRenderingContext2D, d: Drawing, px: Px[]) {
    ctx.save();
    ctx.setLineDash([]);
    ctx.lineWidth = 1.5;
    for (const p of px) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, HANDLE_R, 0, Math.PI * 2);
      ctx.fillStyle = this.bg;
      ctx.fill();
      ctx.strokeStyle = d.style.color.startsWith("rgba") ? "#2962ff" : d.style.color;
      ctx.stroke();
    }
    ctx.restore();
  }

  private rebuildAxisViews() {
    const prices: ISeriesPrimitiveAxisView[] = [];
    const times: ISeriesPrimitiveAxisView[] = [];
    for (const d of this.visible()) {
      const tool = toolByKind(d.kind);
      if (!tool || tool.screen) continue;
      const sel = d.id === this.selected;
      const color = d.style.color.startsWith("rgba") ? "#2962ff" : d.style.color;
      d.points.forEach((a) => {
        const priceAxis = (tool.axis === "price" || tool.axis === "both") && d.style.showPrice;
        if (priceAxis || (sel && tool.axis !== "time")) prices.push(this.axisView(() => this.toPx(a).y, this.fmtPrice(a.p), color));
        if (tool.axis === "time" || tool.axis === "both" || (sel && tool.axis !== "price")) times.push(this.axisView(() => this.toPx(a).x, this.fmtTime(a.t), color));
      });
    }
    this.priceViews = prices;
    this.timeViews = times;
  }

  private axisView(coord: () => number, text: string, color: string): ISeriesPrimitiveAxisView {
    return { coordinate: coord, text: () => text, textColor: () => "#ffffff", backColor: () => color };
  }

  updateAllViews() {
    // Coordinates are read lazily; nothing to recompute on scroll/zoom.
  }
  paneViews() {
    return this.views;
  }
  priceAxisViews() {
    return this.priceViews;
  }
  timeAxisViews() {
    return this.timeViews;
  }

  // ---- hit testing ----

  private hitAt(pos: Px): Hit | null {
    const v = this.view();
    const list = this.visible();
    const sel = list.find((d) => d.id === this.selected);
    if (sel && toolByKind(sel.kind)?.handles !== false) {
      const px = this.pxOf(sel);
      const i = px.findIndex((p) => dist(p, pos) <= HANDLE_R + 3);
      if (i >= 0) return { id: sel.id, handle: i, d: 0 };
    }
    for (let k = list.length - 1; k >= 0; k--) {
      const d = list[k];
      const tool = toolByKind(d.kind);
      if (!tool) continue;
      let dd = Infinity;
      try {
        dd = hitPrims(tool.build(d, this.pxOf(d), v), pos);
      } catch {
        continue;
      }
      if (dd <= HIT_TOL + d.style.width / 2) return { id: d.id, handle: null, d: dd };
    }
    return null;
  }

  /** Lightweight Charts asks this on hover to pick the cursor. */
  hitTest(x: number, y: number): PrimitiveHoveredItem | null {
    if (this.tool || this.cursor === "eraser") return null;
    const h = this.hitAt({ x, y });
    if (!h) return null;
    const d = this.drawings.find((x) => x.id === h.id);
    const locked = this.lockAll || d?.locked;
    return { externalId: h.id, zOrder: "top", cursorStyle: locked ? "default" : h.handle !== null ? "move" : "pointer", distance: h.d, hitTestPriority: h.handle !== null ? 2 : 1 };
  }

  // ---- pointer handling ----

  private rel(e: PointerEvent): Px {
    const r = this.el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private pos(e: PointerEvent): Px | null {
    const p = this.rel(e);
    const { w, h } = this.paneSize();
    return p.x >= 0 && p.x <= w && p.y >= 0 && p.y <= h ? p : null;
  }

  private stop(e: PointerEvent) {
    e.preventDefault();
    e.stopPropagation();
  }

  private newDrawing(tool: ToolDef, a: Anchor, n: number): Drawing {
    return {
      id: newId(),
      kind: tool.kind as DrawingKind,
      points: Array.from({ length: n }, () => ({ ...a })),
      style: { ...DEFAULT_STYLE, ...tool.defaults, ...this.styleFor(tool.kind) },
      locked: false,
      hidden: false,
      show: { ...ALL_SHOWN },
    };
  }

  private onDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const pos = this.pos(e);
    if (!pos || !this.chart) return;
    if (this.measure && !this.preview) {
      this.measure = null;
      this.redraw();
    }

    const tool = this.toolDef();
    if (tool) {
      this.stop(e);
      const a = this.anchorAt(pos, tool);
      if (!a) return;
      this.el.setPointerCapture(e.pointerId);
      if (tool.clicks === "free") {
        this.preview = this.newDrawing(tool, a, 1);
        this.freeDown = true;
        this.placed = 1;
        this.on.progress(1);
      } else if (tool.clicks === "multi") {
        const now = Date.now();
        if (!this.preview) {
          this.preview = this.newDrawing(tool, a, 2);
          this.placed = 1;
        } else {
          const lastPx = this.pxOf(this.preview)[this.placed - 1];
          // Double-click (or clicking the last point again) finishes.
          if ((now - this.lastClick < 350 && dist(lastPx, pos) < 8) || dist(lastPx, pos) < 4) {
            this.finishMulti();
            this.redraw();
            return;
          }
          this.preview.points[this.placed] = a;
          this.placed += 1;
          this.preview.points.push({ ...a });
          if (this.placed >= 1000) this.finishMulti();
        }
        this.lastClick = now;
        this.on.progress(this.placed);
      } else if (!this.preview) {
        this.preview = this.newDrawing(tool, a, tool.clicks);
        this.placed = 1;
        this.downAt = pos;
        if (this.placed >= tool.clicks) this.finish();
        else this.on.progress(this.placed);
      } else {
        this.preview.points[this.placed] = a;
        this.placed += 1;
        if (this.placed >= tool.clicks) this.finish();
        else this.on.progress(this.placed);
      }
      this.redraw();
      return;
    }

    const hit = this.hitAt(pos);
    if (this.cursor === "eraser") {
      if (!hit) return;
      this.stop(e);
      const d = this.drawings.find((x) => x.id === hit.id);
      if (d && !d.locked && !this.lockAll) this.on.commit(this.drawings.filter((x) => x.id !== hit.id));
      return;
    }
    if (!hit) {
      if (this.selected) this.on.select(null);
      return;
    }
    this.stop(e);
    this.on.select(hit.id);
    const d = this.drawings.find((x) => x.id === hit.id);
    const l = this.chart.timeScale().coordinateToLogical(pos.x);
    const p = this.series?.coordinateToPrice(pos.y);
    if (!d || d.locked || this.lockAll || l === null || p === null || p === undefined) return;
    this.drag = { id: d.id, handle: hit.handle, startL: l, startP: p, startPx: pos, orig: d.points.map((x) => ({ ...x })), moved: false };
    this.chart.applyOptions({ handleScroll: NO_DRAG_SCROLL, handleScale: false });
    this.el.setPointerCapture(e.pointerId);
  };

  private onMove = (e: PointerEvent) => {
    const raw = this.rel(e);
    const tool = this.toolDef();

    if (tool && this.preview) {
      const a = this.anchorAt(raw, tool);
      if (!a) return;
      if (tool.clicks === "free") {
        if (!this.freeDown) return;
        const pts = this.preview.points;
        const last = this.toPx(pts[pts.length - 1]);
        if (dist(last, raw) >= 3 && pts.length < 2000) pts.push(a);
      } else {
        for (let i = this.placed; i < this.preview.points.length; i++) this.preview.points[i] = a;
      }
      this.redraw();
      return;
    }

    const g = this.drag;
    if (g) {
      e.stopPropagation();
      const d = this.drawings.find((x) => x.id === g.id);
      const dt = d && toolByKind(d.kind);
      if (!d || !dt) return;
      let pts: Anchor[];
      if (dt.screen) {
        const { w, h } = this.paneSize();
        const dx = ((raw.x - g.startPx.x) / w) * SCREEN;
        const dy = ((raw.y - g.startPx.y) / h) * SCREEN;
        pts = g.orig.map((x) => ({ t: Math.round(Math.min(SCREEN, Math.max(0, x.t + dx))), p: Math.round(Math.min(SCREEN, Math.max(1, x.p + dy))) }));
      } else if (g.handle !== null) {
        const a = this.anchorAt(raw, dt);
        if (!a) return;
        pts = g.orig.map((x, i) => (i === g.handle ? a : x));
      } else {
        const l = this.chart?.timeScale().coordinateToLogical(raw.x);
        const p = this.series?.coordinateToPrice(raw.y);
        if (l === null || l === undefined || p === null || p === undefined) return;
        const dl = dt.clicks === "free" ? l - g.startL : Math.round(l - g.startL);
        const dp = p - g.startP;
        pts = g.orig.map((x) => ({
          t: dl ? logicalToTime(this.bars.times, this.logicalOf(x.t) + dl, this.step) : x.t,
          p: Math.round((x.p + dp) * 100) / 100,
        }));
      }
      g.moved = true;
      this.drawings = this.drawings.map((x) => (x.id === g.id ? { ...x, points: pts } : x));
      this.redraw();
      return;
    }

    if (tool) return;
    const pos = this.pos(e);
    const h = pos ? this.hitAt(pos) : null;
    const id = h?.id ?? null;
    if (id !== this.hover) {
      this.hover = id;
      this.requestUpdate();
    }
  };

  private onUp = (e: PointerEvent) => {
    if (this.el.hasPointerCapture(e.pointerId)) this.el.releasePointerCapture(e.pointerId);
    const tool = this.toolDef();
    if (tool && this.preview) {
      if (tool.clicks === "free") {
        this.freeDown = false;
        if (this.preview.points.length >= 2) this.finish();
        else this.cancel();
        this.redraw();
        return;
      }
      // Press-drag-release also places a two-point drawing (natural on touch).
      if (typeof tool.clicks === "number" && tool.clicks === 2 && this.placed === 1 && this.downAt) {
        if (dist(this.rel(e), this.downAt) > 8) {
          this.preview.points[1] = this.anchorAt(this.rel(e), tool) ?? this.preview.points[1];
          this.placed = 2;
          this.finish();
          this.redraw();
        }
      }
      return;
    }
    const g = this.drag;
    if (!g) return;
    this.drag = null;
    this.chart?.applyOptions({ handleScroll: this.tool ? NO_DRAG_SCROLL : FREE_SCROLL, handleScale: true });
    if (g.moved) this.on.commit(this.drawings);
  };

  private finish() {
    const d0 = this.preview;
    this.preview = null;
    this.placed = 0;
    this.downAt = null;
    this.on.progress(0);
    if (!d0) return;
    const tool = toolByKind(d0.kind);
    if (!tool) return;
    const d = tool.complete ? { ...d0, points: tool.complete(d0.points, this.view()) } : d0;
    if (tool.temp === "zoom") {
      const ls = d.points.map((p) => this.logicalOf(p.t));
      const from = Math.min(...ls);
      const to = Math.max(...ls);
      if (to - from >= 2) this.chart?.timeScale().setVisibleLogicalRange({ from, to });
      this.on.toolDone();
      return;
    }
    if (tool.temp === "measure") {
      this.measure = d;
      this.on.toolDone();
      return;
    }
    this.drawings = [...this.drawings, d];
    this.on.commit(this.drawings);
    this.on.select(d.id);
    this.on.toolDone();
    if (tool.editText) this.on.created(d);
  }
}
