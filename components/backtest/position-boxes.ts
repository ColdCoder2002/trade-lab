/**
 * Trades drawn like TradingView's Long / Short Position tool: from entry to exit, a green
 * reward zone (entry to target, or to the exit price) and a red risk zone (entry to the
 * stop-loss, or to the exit price), with a dashed exit line and a label.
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

export type PositionBox = {
  from: UTCTimestamp;
  to: UTCTimestamp;
  long: boolean;
  entry: number;
  exit: number;
  stop: number | null;
  target: number | null;
  label: string;
  win: boolean;
};

type Target = Parameters<IPrimitivePaneRenderer["draw"]>[0];

const GREEN = "rgba(34,197,94,";
const RED = "rgba(239,68,68,";

export class PositionBoxes implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null;
  private series: ISeriesApi<SeriesType> | null = null;
  private boxes: PositionBox[] = [];
  private selected: number | null = null;
  private requestUpdate: () => void = () => {};
  private readonly views: IPrimitivePaneView[];

  constructor() {
    const renderer: IPrimitivePaneRenderer = { draw: (t) => this.draw(t) };
    this.views = [{ renderer: () => renderer, zOrder: () => "bottom" }];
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

  set(boxes: PositionBox[], selected: number | null) {
    this.boxes = boxes;
    this.selected = selected;
    this.requestUpdate();
  }

  updateAllViews() {}

  paneViews() {
    return this.views;
  }

  private draw(target: Target) {
    const chart = this.chart;
    const series = this.series;
    if (!chart || !series) return;
    const ts = chart.timeScale();
    const spacing = ts.options().barSpacing;
    target.useBitmapCoordinateSpace(({ context: ctx, horizontalPixelRatio: hr, verticalPixelRatio: vr }) => {
      this.boxes.forEach((b, i) => {
        const x1 = ts.timeToCoordinate(b.from);
        const x2 = ts.timeToCoordinate(b.to);
        const ye = series.priceToCoordinate(b.entry);
        const yx = series.priceToCoordinate(b.exit);
        if (x1 === null || x2 === null || ye === null || yx === null) return;
        const left = x1 * hr;
        const right = Math.max(x2, x1 + Math.max(spacing, 6)) * hr;
        const w = right - left;
        const strong = i === this.selected;
        const fill = strong ? 0.32 : 0.16;

        // reward zone: toward the target (or the exit if no target / the trade won without one)
        const rewardPrice = b.target ?? (b.win ? b.exit : null);
        const yr = rewardPrice === null ? null : series.priceToCoordinate(rewardPrice);
        if (yr !== null) {
          ctx.fillStyle = `${GREEN}${fill})`;
          ctx.fillRect(left, Math.min(ye, yr) * vr, w, Math.abs(yr - ye) * vr);
        }
        // risk zone: toward the stop (or the exit when it lost without a stop)
        const riskPrice = b.stop ?? (!b.win ? b.exit : null);
        const ys = riskPrice === null ? null : series.priceToCoordinate(riskPrice);
        if (ys !== null) {
          ctx.fillStyle = `${RED}${fill})`;
          ctx.fillRect(left, Math.min(ye, ys) * vr, w, Math.abs(ys - ye) * vr);
        }

        ctx.lineWidth = (strong ? 2 : 1) * hr;
        // entry line
        ctx.strokeStyle = "rgba(148,163,184,0.9)";
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(left, ye * vr);
        ctx.lineTo(right, ye * vr);
        ctx.stroke();
        // exit line
        ctx.strokeStyle = b.win ? `${GREEN}1)` : `${RED}1)`;
        ctx.setLineDash([4 * hr, 3 * hr]);
        ctx.beginPath();
        ctx.moveTo(left, yx * vr);
        ctx.lineTo(right, yx * vr);
        ctx.stroke();
        ctx.setLineDash([]);

        if (w > 40 * hr || strong) {
          const top = Math.min(ye, yx, yr ?? ye, ys ?? ye) * vr;
          ctx.font = `${11 * vr}px system-ui, sans-serif`;
          ctx.fillStyle = b.win ? `${GREEN}1)` : `${RED}1)`;
          ctx.fillText(b.label, left + 3 * hr, top - 4 * vr);
        }
      });
    });
  }
}
