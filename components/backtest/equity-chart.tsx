"use client";

import { AreaSeries, createChart, LineSeries } from "lightweight-charts";
import { useEffect, useRef } from "react";

import type { BacktestResult } from "@/lib/backtest/types";
import { DOWN, baseOptions, chartTime } from "@/components/chart/chart-theme";

/** Equity curve (right scale) with the drawdown underneath (left scale, %). */
export function EquityChart({ r }: { r: BacktestResult }) {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!box.current) return;
    const intraday = r.product === "MIS";
    const c = createChart(box.current, {
      ...baseOptions(intraday),
      leftPriceScale: { visible: true, borderColor: "rgba(63,63,70,0.6)", scaleMargins: { top: 0.75, bottom: 0 } },
      rightPriceScale: { borderColor: "rgba(63,63,70,0.6)", scaleMargins: { top: 0.05, bottom: 0.3 } },
    });
    const equity = c.addSeries(LineSeries, { color: "#34d399", lineWidth: 2, priceLineVisible: false, title: "Equity" });
    const dd = c.addSeries(AreaSeries, {
      priceScaleId: "left",
      lineColor: DOWN,
      topColor: "rgba(239,68,68,0.05)",
      bottomColor: "rgba(239,68,68,0.35)",
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      invertFilledArea: true,
      title: "Drawdown %",
    });
    equity.setData(r.equity.map((p) => ({ time: chartTime(p.t), value: Number(p.equity) })));
    dd.setData(r.equity.map((p) => ({ time: chartTime(p.t), value: Number(p.drawdown_pct) })));
    c.timeScale().fitContent();
    return () => c.remove();
  }, [r]);

  return <div ref={box} className="h-72 w-full sm:h-80" aria-label="Equity and drawdown chart" />;
}
