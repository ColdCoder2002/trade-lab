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
import { toolByKind, type View } from "../../lib/drawings/tools";
import { DEFAULT_STYLE, ALL_SHOWN, newId, type Anchor, type CursorMode, type Drawing, type DrawingKind, type Magnet } from "../../lib/drawings/types";
import type { IntervalGroup } from "../../lib/studies";

export type EngineBars = { times: number[]; open: number[]; high: number[]; low: number[]; close: number[] };

export type EngineEvents = {
  /** A finished change (place, move, erase): save it and add an undo step. */
  commit: (list: Drawing[]) => void;
  select: (id: string | null) => void;
  /** Placement progress: clicks done so far (0 = idle). */
  progress: (placed: number) => void;
  /** The current tool finished one drawing (drop back to the cursor unless "stay"). */
  toolDone: () => void;
};

type DrawTarget = Parameters<IPrimitivePaneRenderer["draw"]>[0];
type Hit = { id: string; handle: number | null; d: number };
type Drag = { id: string; handle: number | null; startL: number; startP: number; orig: Anchor[]; moved: boolean; pointer: number };

const HANDLE_R = 5;
const HIT_TOL = 6;
const FREE_SCROLL = { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: true };
const NO_DRAG_SCROLL = { mouseWheel: true, pressedMouseMove: false, horzTouchDrag: false, vertTouchDrag: false };

export class DrawingEngine implements ISeriesPrimitive<Time> {
  drawings: Drawing[] = [];
  tool: DrawingKind | null = null;
  cursor: CursorMode = "cross";
  magnet: Magnet = "off";
  lockAll = false;
  hideAll = false;
  group: IntervalGroup = "days";
  selected: string | null = null;
  bg = "#ffffff";
  fmtPrice: (p: number) => string = (p) => p.toFixed(2);
  fmtTime: (t: number) => string = (t) => new Date(t * 1000).toISOString();
  /** Style for new drawings of each kind (last used). */
  styleFor: (k: DrawingKind) => Partial<Drawing["style"]> = () => ({});

  private chart: IChartApi | null = null;
  private series: ISeriesApi<SeriesType> | null = null;
  private requestUpdate: () => void = () => {};
  private bars: EngineBars = { times: [], open: [], high: [], low: [], close: [] };
  private step = 86400;
  private hover: string | null = null;
  private preview: Drawing | null = null;
  private placed = 0;
  private downAt: Px | null = null;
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

  setBars(b: EngineBars) {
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

  /** Esc: drop a half-placed drawing. Returns true if there was one. */
  cancel(): boolean {
    const had = !!this.preview;
    this.preview = null;
    this.placed = 0;
    this.downAt = null;
    this.on.progress(0);
    this.redraw();
    return had;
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

  private toPx = (a: Anchor): Px => {
    const l = timeToLogical(this.bars.times, a.t, this.step);
    const x = this.chart?.timeScale().logicalToCoordinate(l as Logical) ?? null;
    const y = this.series?.priceToCoordinate(a.p) ?? null;
    return { x: x ?? -1e6, y: y ?? -1e6 };
  };

  private logicalAt(x: number): number | null {
    const l = this.chart?.timeScale().coordinateToLogical(x);
    return l === null || l === undefined ? null : Math.round(l);
  }

  /** Pointer → anchor, snapped to a bar and (with the magnet) to its O/H/L/C. */
  private anchorAt(pos: Px): Anchor | null {
    const l = this.logicalAt(pos.x);
    const p = this.series?.coordinateToPrice(pos.y);
    if (l === null || p === null || p === undefined) return null;
    let price: number = p;
    const b = this.bars;
    if (this.magnet !== "off" && l >= 0 && l < b.times.length && this.series) {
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
      barsBetween: (t1, t2) => timeToLogical(this.bars.times, t2, this.step) - timeToLogical(this.bars.times, t1, this.step),
      bg: this.bg,
    };
  }

  private visible(): Drawing[] {
    if (this.hideAll) return [];
    return this.drawings.filter((d) => !d.hidden && d.show[this.group] && toolByKind(d.kind));
  }

  // ---- drawing ----

  private draw(target: DrawTarget) {
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const v = { ...this.view(), w: mediaSize.width };
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, v.w, v.h);
      ctx.clip();
      const list = this.preview ? [...this.visible(), this.preview] : this.visible();
      for (const d of list) {
        const tool = toolByKind(d.kind);
        if (!tool) continue;
        const px = d.points.map(this.toPx);
        ctx.save();
        tool.render(ctx, d, px, v);
        ctx.restore();
        if (d.id === this.selected || d.id === this.hover || d === this.preview) this.drawHandles(ctx, d, px);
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
      ctx.strokeStyle = d.style.color;
      ctx.stroke();
    }
    ctx.restore();
  }

  private rebuildAxisViews() {
    const prices: ISeriesPrimitiveAxisView[] = [];
    const times: ISeriesPrimitiveAxisView[] = [];
    for (const d of this.visible()) {
      const tool = toolByKind(d.kind);
      if (!tool) continue;
      const sel = d.id === this.selected;
      const color = d.style.color;
      d.points.forEach((a) => {
        if ((tool.axis === "price" || tool.axis === "both") && d.style.showPrice) prices.push(this.axisView(() => this.toPx(a).y, this.fmtPrice(a.p), color));
        else if (sel && tool.axis !== "time") prices.push(this.axisView(() => this.toPx(a).y, this.fmtPrice(a.p), color));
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
    if (sel) {
      const px = sel.points.map(this.toPx);
      const i = px.findIndex((p) => dist(p, pos) <= HANDLE_R + 3);
      if (i >= 0) return { id: sel.id, handle: i, d: 0 };
    }
    for (let k = list.length - 1; k >= 0; k--) {
      const d = list[k];
      const tool = toolByKind(d.kind);
      if (!tool) continue;
      const px = d.points.map(this.toPx);
      const dd = tool.hit(d, px, pos, v);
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

  private pos(e: PointerEvent): Px | null {
    const r = this.el.getBoundingClientRect();
    const p = { x: e.clientX - r.left, y: e.clientY - r.top };
    const { w, h } = this.paneSize();
    return p.x >= 0 && p.x <= w && p.y >= 0 && p.y <= h ? p : null;
  }

  private stop(e: PointerEvent) {
    e.preventDefault();
    e.stopPropagation();
  }

  private onDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const pos = this.pos(e);
    if (!pos || !this.chart) return;

    if (this.tool) {
      this.stop(e);
      const a = this.anchorAt(pos);
      const tool = toolByKind(this.tool);
      if (!a || !tool) return;
      if (!this.preview) {
        this.preview = {
          id: newId(),
          kind: this.tool,
          points: Array.from({ length: tool.clicks }, () => ({ ...a })),
          style: { ...DEFAULT_STYLE, ...tool.defaults, ...this.styleFor(this.tool) },
          locked: false,
          hidden: false,
          show: { ...ALL_SHOWN },
        };
        this.placed = 1;
        this.downAt = pos;
      } else {
        this.preview.points[this.placed] = a;
        this.placed += 1;
      }
      if (this.placed >= tool.clicks) this.finish();
      else {
        this.on.progress(this.placed);
        this.el.setPointerCapture(e.pointerId);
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
    this.drag = { id: d.id, handle: hit.handle, startL: l, startP: p, orig: d.points.map((x) => ({ ...x })), moved: false, pointer: e.pointerId };
    this.chart.applyOptions({ handleScroll: NO_DRAG_SCROLL, handleScale: false });
    this.el.setPointerCapture(e.pointerId);
  };

  private onMove = (e: PointerEvent) => {
    const r = this.el.getBoundingClientRect();
    const raw = { x: e.clientX - r.left, y: e.clientY - r.top };

    if (this.tool && this.preview) {
      const a = this.anchorAt(raw);
      if (a) for (let i = this.placed; i < this.preview.points.length; i++) this.preview.points[i] = a;
      this.redraw();
      return;
    }

    const g = this.drag;
    if (g) {
      e.stopPropagation();
      const d = this.drawings.find((x) => x.id === g.id);
      if (!d) return;
      let pts: Anchor[];
      if (g.handle !== null) {
        const a = this.anchorAt(raw);
        if (!a) return;
        pts = g.orig.map((x, i) => (i === g.handle ? a : x));
      } else {
        const l = this.chart?.timeScale().coordinateToLogical(raw.x);
        const p = this.series?.coordinateToPrice(raw.y);
        if (l === null || l === undefined || p === null || p === undefined) return;
        const dl = Math.round(l - g.startL);
        const dp = p - g.startP;
        pts = g.orig.map((x) => ({
          t: dl ? logicalToTime(this.bars.times, timeToLogical(this.bars.times, x.t, this.step) + dl, this.step) : x.t,
          p: Math.round((x.p + dp) * 100) / 100,
        }));
      }
      g.moved = true;
      this.drawings = this.drawings.map((x) => (x.id === g.id ? { ...x, points: pts } : x));
      this.redraw();
      return;
    }

    if (this.tool) return;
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
    // Press-drag-release also places a two-point drawing (natural on touch).
    if (this.tool && this.preview && this.placed === 1 && this.downAt) {
      const r = this.el.getBoundingClientRect();
      const p = { x: e.clientX - r.left, y: e.clientY - r.top };
      if (dist(p, this.downAt) > 8 && this.preview.points.length === 2) {
        this.placed = 2;
        this.finish();
        this.redraw();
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
    const d = this.preview;
    this.preview = null;
    this.placed = 0;
    this.downAt = null;
    this.on.progress(0);
    if (!d) return;
    this.drawings = [...this.drawings, d];
    this.on.commit(this.drawings);
    this.on.select(d.id);
    this.on.toolDone();
  }
}
