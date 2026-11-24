/**
 * Backtest trades on the price chart: a soft band over each holding period (green = win,
 * red = loss) with a coloured strip along the top, an entry dot, an exit dot and a dashed
 * line between them. The selected trade (or all, when switched on) also shows its
 * stop-loss and target zones.
 */

import type {
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  SeriesAttachedParameter,
  SeriesType,
  Time,
  UTCTimestamp,
} from "lightweight-charts";

export type TradeMark = {
  from: UTCTimestamp;
  to: UTCTimestamp;
  long: boolean;
  entry: number;
  exit: number;
  stop: number | null;
  target: number | null;
  win: boolean;
  open: boolean;
  label: string; // "+10.3%"
};

export type OverlayOptions = { labels: boolean; zones: boolean; ring: string };

type Target = Parameters<IPrimitivePaneRenderer["draw"]>[0];

const GREEN = (a: number) => `rgba(16,185,129,${a})`;
const RED = (a: number) => `rgba(239,68,68,${a})`;
const SKY = "#38bdf8";
const PINK = "#f472b6";

export class TradeOverlay implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null;
  private series: ISeriesApi<SeriesType> | null = null;
  private trades: TradeMark[] = [];
  private selected: number | null = null;
  private hovered: number | null = null;
  private opts: OverlayOptions = { labels: true, zones: false, ring: "#09090b" };
  private requestUpdate: () => void = () => {};
  private readonly views: IPrimitivePaneView[];

  constructor() {
    const below: IPrimitivePaneRenderer = { draw: (t) => this.drawBelow(t) };
    const above: IPrimitivePaneRenderer = { draw: (t) => this.drawAbove(t) };
    this.views = [
      { renderer: () => below, zOrder: () => "bottom" },
      { renderer: () => above, zOrder: () => "top" },
    ];
  }

  attachTo(chart: IChartApi, series: ISeriesApi<SeriesType>) {
    this.chart = chart;
    series.attachPrimitive(this);
  }

  attached(p: SeriesAttachedParameter<Time>) {
    this.series = p.series as ISeriesApi<SeriesType>;
    this.requestUpdate = p.requestUpdate;
  }

  detached() {
    this.series = null;
  }

  set(trades: TradeMark[], opts: OverlayOptions) {
    this.trades = trades;
    this.opts = opts;
    this.requestUpdate();
  }

  focus(selected: number | null, hovered: number | null) {
    if (selected === this.selected && hovered === this.hovered) return;
    this.selected = selected;
    this.hovered = hovered;
    this.requestUpdate();
  }

  updateAllViews() {}

  paneViews() {
    return this.views;
  }

  /** Pixel geometry of one trade, or null when it is off screen. */
  private geo(t: TradeMark) {
    const ts = this.chart?.timeScale();
    const s = this.series;
    if (!ts || !s) return null;
    const x1 = ts.timeToCoordinate(t.from);
    const x2 = ts.timeToCoordinate(t.to);
    const ye = s.priceToCoordinate(t.entry);
    const yx = s.priceToCoordinate(t.exit);
    if (x1 === null || ye === null || yx === null) return null;
    const spacing = ts.options().barSpacing;
    const right = Math.max(x2 ?? x1, x1 + Math.max(spacing * 0.6, 3));
    return { x1, x2: right, ye, yx };
  }

  private drawBelow(target: Target) {
    target.useBitmapCoordinateSpace(({ context: ctx, horizontalPixelRatio: hr, verticalPixelRatio: vr, bitmapSize }) => {
      const s = this.series;
      if (!s) return;
      this.trades.forEach((t, i) => {
        const g = this.geo(t);
        if (!g) return;
        const focus = i === this.selected || i === this.hovered;
        const left = g.x1 * hr;
        const w = (g.x2 - g.x1) * hr;
        // holding-period band and the strip along the top
        ctx.fillStyle = t.win ? GREEN(focus ? 0.14 : 0.06) : RED(focus ? 0.14 : 0.06);
        ctx.fillRect(left, 0, w, bitmapSize.height);
        ctx.fillStyle = t.win ? GREEN(0.85) : RED(0.85);
        ctx.fillRect(left, 0, w, 4 * vr);

        if (!(this.opts.zones || i === this.selected)) return;
        const zone = (price: number | null, color: string) => {
          const y = price === null ? null : s.priceToCoordinate(price);
          if (y === null) return;
          ctx.fillStyle = color;
          ctx.fillRect(left, Math.min(g.ye, y) * vr, w, Math.abs(y - g.ye) * vr);
        };
        zone(t.target, GREEN(0.2));
        zone(t.stop, RED(0.2));
      });
    });
  }

  private drawAbove(target: Target) {
    target.useBitmapCoordinateSpace(({ context: ctx, horizontalPixelRatio: hr, verticalPixelRatio: vr }) => {
      const dot = (x: number, y: number, r: number, color: string) => {
        ctx.beginPath();
        ctx.arc(x * hr, y * vr, (r + 2) * hr, 0, Math.PI * 2);
        ctx.fillStyle = this.opts.ring;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x * hr, y * vr, r * hr, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
      };
      this.trades.forEach((t, i) => {
        const g = this.geo(t);
        if (!g) return;
        const focus = i === this.selected || i === this.hovered;
        const color = t.win ? GREEN(1) : RED(1);
        const xEnd = this.chart?.timeScale().timeToCoordinate(t.to) ?? g.x2;

        ctx.strokeStyle = t.win ? GREEN(focus ? 1 : 0.7) : RED(focus ? 1 : 0.7);
        ctx.lineWidth = (focus ? 2 : 1.25) * hr;
        ctx.setLineDash([5 * hr, 4 * hr]);
        ctx.beginPath();
        ctx.moveTo(g.x1 * hr, g.ye * vr);
        ctx.lineTo(xEnd * hr, g.yx * vr);
        ctx.stroke();
        ctx.setLineDash([]);

        const r = focus ? 4.5 : 3.5;
        dot(g.x1, g.ye, r, t.long ? SKY : PINK);
        if (!t.open) dot(xEnd, g.yx, r, color);

        const wide = (g.x2 - g.x1) >= 34;
        if (!(focus || (this.opts.labels && wide))) return;
        const text = focus ? `#${i + 1}  ${t.label}` : t.label;
        ctx.font = `600 ${11 * vr}px system-ui, sans-serif`;
        const tw = ctx.measureText(text).width;
        const padX = 5 * hr;
        const h = 16 * vr;
        const cx = ((g.x1 + xEnd) / 2) * hr;
        const top = Math.min(g.ye, g.yx) * vr - h - 8 * vr;
        const bx = Math.max(2 * hr, cx - tw / 2 - padX);
        ctx.fillStyle = t.win ? GREEN(focus ? 0.95 : 0.85) : RED(focus ? 0.95 : 0.85);
        ctx.beginPath();
        ctx.roundRect(bx, top, tw + padX * 2, h, 4 * hr);
        ctx.fill();
        ctx.fillStyle = "#fff";
        ctx.textBaseline = "middle";
        ctx.fillText(text, bx + padX, top + h / 2);
      });
    });
  }
}
