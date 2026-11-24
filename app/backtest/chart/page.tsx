import type { Metadata } from "next";

import { ChartView } from "@/components/backtest/chart-view";

export const metadata: Metadata = { title: "Backtest chart · Trade-Lab" };

export default function BacktestChartPage() {
  return <ChartView />;
}
